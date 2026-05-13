import { Page, ElementHandle } from 'playwright';
import { ScraperEngine, extractBySelectors, detectAccessDenied, BlockDetection } from './scraper';
import { loadPluginByDomain } from './plugin';
import { ScrapedData } from '../models/common';
import { URL } from 'node:url';
import { resolveUrl, isValidPageUrl, extractBestImage, extractBestTitle, extractBestPriceAsync, extractBestSnippetAsync, extractBestLink, normalizeEntityOutput, normalizeJsonLdProduct, normalizeJsonLdArticle, deepSanitizeNulls, withRetry, waitForDynamicContent, isMeaningfulSnippet, enrichEntity, isJunkBannerText, isMeaningfulTitle } from './robustExtract';
import { extractPriceAllMethods, buildPagePriceCache, setupPriceInterception } from './priceExtractor';
import { extractListingSignals, enrichProductSignals, extractSignalsFromJsonLd } from './productEnrichment';

export type CrawlOptions = {
  startUrl: string;
  selectors?: Record<string, string>;
  maxPages?: number; // default 50
  maxDepth?: number; // default 3
  sameOriginOnly?: boolean; // default true
  includePathRegex?: string; // optional include filter
  excludePathRegex?: string; // optional exclude filter
  delayMs?: number; // between pages
  maxScrolls?: number; // optional infinite scroll attempts
};

export type CrawlStatus = {
  status: 'idle' | 'running' | 'completed' | 'stopped' | 'failed';
  savedToDb: number;
  domain: string | null;
  startUrl: string | null;
  startedAt: number | null;
  elapsedSec: number;
  lastVisitedUrl: string | null;
  pagesVisited: number;
  linksDiscovered: number;
  queueLength: number;
  errorsCount: number;
  // Per-page counting
  imagesFound: number;
  pricesFound: number;
  productsFound: number;
  apiResponsesCaptured: number;
  jsonLdFound: number;
};

let _status: CrawlStatus = {
  status: 'idle',
  domain: null,
  startUrl: null,
  startedAt: null,
  elapsedSec: 0,
  lastVisitedUrl: null,
  pagesVisited: 0,
  linksDiscovered: 0,
  queueLength: 0,
  errorsCount: 0,
  imagesFound: 0,
  pricesFound: 0,
  productsFound: 0,
  apiResponsesCaptured: 0,
  jsonLdFound: 0,
  savedToDb: 0,
};
let _stopRequested = false;
let _activeEngine: ScraperEngine | null = null;
let _activePage: Page | null = null;

function resetStatus(startUrl: string) {
  const domain = new URL(startUrl).hostname.replace(/^www\./, '');
  _status = {
    status: 'running',
    domain,
    startUrl,
    startedAt: Date.now(),
    elapsedSec: 0,
    lastVisitedUrl: null,
    pagesVisited: 0,
    linksDiscovered: 0,
    queueLength: 0,
    errorsCount: 0,
    imagesFound: 0,
    pricesFound: 0,
    productsFound: 0,
    apiResponsesCaptured: 0,
    jsonLdFound: 0,
    savedToDb: 0,
  };
  _stopRequested = false;
}

function tickElapsed() {
  if (_status.startedAt) {
    _status.elapsedSec = Math.floor((Date.now() - _status.startedAt) / 1000);
  }
}

export function getCrawlStatus(): CrawlStatus {
  tickElapsed();
  return { ..._status };
}

export function requestCrawlStop() {
  _stopRequested = true;
  _status.status = 'stopped';
  // Forcibly cancel any in-flight Playwright operations so the loop
  // unblocks immediately instead of waiting for the next iteration.
  const page = _activePage;
  const engine = _activeEngine;
  _activePage = null;
  _activeEngine = null;
  if (page) {
    try { page.context().close().catch(() => {}); } catch {}
  }
  if (engine) {
    try { engine.close().catch(() => {}); } catch {}
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'msclkid', 'mc_cid', 'mc_eid',
  'ref', '_ga', '_gl', 'yclid', 'twclid',
]);

function normalizeUrl(base: URL, href: string): string | null {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    // strip hash
    u.hash = '';
    // strip tracking params
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) u.searchParams.delete(key);
    }
    // normalize trailing slashes except root
    if (u.pathname !== '/' && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.replace(/\/+$/, '');
    }
    return u.toString();
  } catch {
    return null;
  }
}

async function extractStructured(page: Page) {
  // JSON-LD
  const jsonld = await page.$$eval('script[type="application/ld+json"]', (els) =>
    els
      .map((el) => {
        try {
          const txt = el.textContent || '';
          return JSON.parse(txt);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
  );

  // Microdata (simplified)
  const microdata = await page.$$eval('[itemscope]', (scopes) =>
    scopes.map((scope) => {
      const obj: any = {};
      const type = scope.getAttribute('itemtype') || '';
      obj.type = type.split('/').pop();
      const props: any = {};
      scope.querySelectorAll('[itemprop]').forEach((p: any) => {
        const name = p.getAttribute('itemprop') || '';
        let val = p.getAttribute('content') || p.getAttribute('href') || p.getAttribute('src') || p.textContent || '';
        val = (val || '').trim();
        if (name) props[name] = props[name] ? ([] as any[]).concat(props[name], val) : val;
      });
      obj.props = props;
      return obj;
    })
  );

  // OpenGraph / Twitter
  const og = Object.fromEntries(
    await page.$$eval('meta[property^="og:"]', (ms) => ms.map((m) => [m.getAttribute('property')!, m.getAttribute('content') || '']))
  );
  const twitter = Object.fromEntries(
    await page.$$eval('meta[name^="twitter:"]', (ms) => ms.map((m) => [m.getAttribute('name')!, m.getAttribute('content') || '']))
  );

  return { jsonld, microdata, og, twitter };
}

function guessPageType(schema: { jsonld: any[]; microdata: any[]; og: Record<string, string> }) {
  const types: string[] = [];
  for (const j of schema.jsonld || []) {
    const t = (j && (j['@type'] || j['@graph']?.map?.((g: any) => g['@type']))) || null;
    if (Array.isArray(t)) types.push(...t.map((x) => String(x)));
    else if (t) types.push(String(t));
  }
  for (const m of schema.microdata || []) {
    if (m?.type) types.push(String(m.type));
  }
  const set = new Set(types.map((x) => x.toLowerCase()));
  if (set.has('product')) return 'product';
  if (set.has('article') || set.has('newsarticle') || set.has('blogposting')) return 'article';
  if (set.has('itemlist')) return 'listing';
  return 'unknown';
}

async function detectListingSignature(page: Page) {
  const signatures = await page.$$eval('body *', (nodes) => {
    const map = new Map<string, number>();
    for (const n of nodes) {
      const classes = (n as HTMLElement).classList ? Array.from((n as HTMLElement).classList).sort().join('.') : '';
      const key = `${n.tagName}.${classes}`;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return Array.from(map.entries())
      .filter(([, count]) => count > 8)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
  });
  return signatures;
}

function extractPriceLike(text: string): string | null {
  const m = text.match(/([$€£₹]\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?|\d+[,.]?\d*\s?(?:USD|EUR|GBP|INR))/i);
  return m ? m[0] : null;
}

function entityQualityScore(e: Record<string, any>): number {
  let score = 0;
  if (e.title && e.title.length >= 8 && !isJunkBannerText(e.title)) score += 3;
  else if (e.title && e.title.length >= 4 && !isJunkBannerText(e.title)) score += 1;
  if (e.url && isValidPageUrl(e.url)) score += 3;
  if (e.image) score += 2;
  if (e.price) score += 2;
  if (e.snippet && isMeaningfulSnippet(e.snippet)) score += 2;
  else if (e.snippet && e.snippet.length >= 20) score += 1;
  return score;
}

function deduplicateEntities(entities: Record<string, any>[]): Record<string, any>[] {
  const seen = new Map<string, Record<string, any>>();
  const seenSnippets = new Set<string>();
  for (const e of entities) {
    // Skip entries with junk banner titles
    if (e.title && isJunkBannerText(e.title)) continue;

    // Dedup by title (normalized lowercase), keeping the one with more fields
    const key = (e.title || '').toLowerCase().trim();
    if (!key) {
      // No title — dedup by URL instead
      const urlKey = e.url || '';
      if (urlKey && seen.has(`url:${urlKey}`)) continue;
      if (urlKey) seen.set(`url:${urlKey}`, e);
      else seen.set(`notitle:${seen.size}`, e);
      continue;
    }

    // Skip near-duplicate snippets (first 80 chars match)
    const snippetKey = (e.snippet || '').toLowerCase().trim().slice(0, 80);
    if (snippetKey && snippetKey.length > 20 && seenSnippets.has(snippetKey)) {
      const existing = seen.get(key);
      if (existing && entityQualityScore(e) <= entityQualityScore(existing)) continue;
    }
    if (snippetKey && snippetKey.length > 20) seenSnippets.add(snippetKey);

    const existing = seen.get(key);
    if (!existing || entityQualityScore(e) > entityQualityScore(existing)) {
      seen.set(key, e);
    }
  }
  return Array.from(seen.values());
}

function normalizeToProducts(
  items: Record<string, any>[],
  pageMeta: { title: string; description: string; canonical: string; og: Record<string, string> },
  pageUrl: string,
  pageType: string,
): Array<Record<string, any>> {
  return items
    .filter((item) => {
      // Must have a meaningful title — skip junk like "Skip to Content"
      const title = (item.title || '').trim();
      if (!title) return false;
      if (!isMeaningfulTitle(title)) return false;
      if (isJunkBannerText(title)) return false;
      // For listing items, require at least a title + one more field (url/price/image)
      if (pageType === 'listing') {
        const hasExtra = !!(item.price || item.image || (item.url && item.url !== pageUrl));
        if (!hasExtra) return false;
      }
      return true;
    })
    .map((item) => ({
      page_name: pageMeta.title || pageMeta.og?.['og:title'] || '',
      product_title: item.title || '',
      price: item.price || '',
      image_url: item.image || '',
      product_url: item.url || pageUrl,
      metadata: {
        snippet: item.snippet || item.description || '',
        description: item.description || item.snippet || '',
        brand: item.brand || '',
        sku: item.sku || '',
        author: item.author || '',
        date: item.date || item.datePublished || '',
        rating: item.rating || '',
        review_count: item.reviewCount || 0,
        availability: item.availability || '',
        variants: item.variants || [],
        category: item.category || '',
        specs: item.specs || {},
        source_url: pageUrl,
        page_type: pageType,
      },
    }));
}

async function extractCardMetadata(el: ElementHandle): Promise<{
  brand: string;
  sku: string;
  category: string;
  description: string;
  author: string;
  date: string;
}> {
  return el.evaluate((root: any) => {
    const getText = (sel: string): string => {
      const el = root.querySelector(sel);
      return el ? (el.getAttribute('content') || el.textContent || '').trim() : '';
    };

    // Brand: itemprop, data-attr, class patterns, data-product JSON
    let brand =
      getText('[itemprop="brand"]') ||
      getText('[data-brand]') ||
      getText('[class*="brand"]') ||
      getText('[class*="manufacturer"]') ||
      '';
    // Try data-product JSON for brand
    if (!brand) {
      const dpEl = root.querySelector('[data-product]') || (root.getAttribute?.('data-product') ? root : null);
      if (dpEl) {
        try {
          const dp = JSON.parse(dpEl.getAttribute('data-product') || '{}');
          if (dp.brand) brand = dp.brand;
        } catch {}
      }
    }

    // Helper: get attribute from self or first matching descendant
    const getAttr = (sel: string, attr: string): string => {
      // Check self first
      if (root.matches?.(sel)) return root.getAttribute(attr) || '';
      const child = root.querySelector(sel);
      return child ? (child.getAttribute(attr) || '') : '';
    };

    // SKU: itemprop, data-attr, data-product JSON (on self or children)
    let sku =
      getText('[itemprop="sku"]') ||
      getAttr('[data-sku]', 'data-sku') ||
      getAttr('[data-product-id]', 'data-product-id') ||
      (root.getAttribute?.('data-id') || '') ||
      '';
    // Try data-product JSON attribute (e.g. data-product='{"sku":"ABC123"}')
    if (!sku || !brand) {
      const dpJson = (root.getAttribute?.('data-product') || '') ||
        (root.querySelector?.('[data-product]')?.getAttribute('data-product') || '');
      if (dpJson) {
        try {
          const dp = JSON.parse(dpJson);
          if (!sku && dp.sku) sku = dp.sku;
          if (!brand && dp.brand) brand = dp.brand;
        } catch {}
      }
    }

    // Category: itemprop, data-category on self or children, class patterns
    const category =
      getText('[itemprop="category"]') ||
      getAttr('[data-category]', 'data-category') ||
      (root.closest?.('[data-category]')?.getAttribute('data-category') || '') ||
      getText('[class*="category"]') ||
      getText('[class*="department"]') ||
      '';

    // Description: itemprop, class patterns
    const description =
      getText('[itemprop="description"]') ||
      getText('[class*="description"]') ||
      getText('[class*="summary"]') ||
      getText('[class*="subtitle"]') ||
      getText('[class*="tagline"]') ||
      '';

    // Author
    const author =
      getText('[itemprop="author"]') ||
      getText('[class*="author"]') ||
      getText('[rel="author"]') ||
      '';

    // Date
    const dateEl = root.querySelector('[itemprop="datePublished"], time[datetime], [class*="date"]');
    const date = dateEl
      ? (dateEl.getAttribute('content') || dateEl.getAttribute('datetime') || dateEl.textContent || '').trim()
      : '';

    return { brand, sku, category, description, author, date };
  }).catch((err) => {
    process.stderr.write(`[extractCardMetadata] ${err?.message || err}\n`);
    return { brand: '', sku: '', category: '', description: '', author: '', date: '' };
  });
}

async function extractEntitiesFromHandles(
  handles: ElementHandle[],
  baseUrl: string,
  page?: Page,
  pagePriceCache?: Map<string, string>,
): Promise<Record<string, any>[]> {
  const raw: Record<string, any>[] = [];
  for (const it of handles) {
    const title = await extractBestTitle(it);
    const href = await extractBestLink(it, baseUrl);
    let image = await extractBestImage(it, baseUrl);

    // Fallback: if no image found inside the element, try the parent container
    // Many sites structure cards where the image is a sibling, not a child
    if (!image && page) {
      image = await it.evaluate((el: any) => {
        const parent = el.parentElement;
        if (!parent) return '';
        // Check parent and its children for img elements not in our element
        const imgs = parent.querySelectorAll('img');
        for (const img of Array.from(imgs) as HTMLImageElement[]) {
          if (el.contains(img)) continue; // already checked
          const src = img.getAttribute('data-src') || img.getAttribute('data-lazy-src')
            || img.getAttribute('data-original') || img.getAttribute('src') || '';
          if (src && !src.startsWith('data:') && !/placeholder|spacer|pixel|blank/i.test(src)) {
            return src;
          }
        }
        // Check parent's background-image
        const bg = parent.querySelector('[style*="background"]');
        if (bg) {
          const style = bg.getAttribute('style') || '';
          const m = style.match(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i);
          if (m && m[1] && !m[1].startsWith('data:')) return m[1];
        }
        return '';
      }).catch(() => '');
      if (image) image = resolveUrl(baseUrl, image);
    }

    // Fallback: try to find the image by matching the product link's href
    // If the card has a link, see if there's an <a> with the same href that wraps an image
    if (!image && href && page) {
      image = await page.evaluate((productHref: string) => {
        const links = document.querySelectorAll(`a[href="${productHref}"], a[href$="${productHref}"]`);
        for (const a of Array.from(links)) {
          const img = a.querySelector('img');
          if (img) {
            const src = img.getAttribute('data-src') || img.getAttribute('data-lazy-src')
              || img.getAttribute('data-original') || img.getAttribute('src') || '';
            if (src && !src.startsWith('data:') && !/placeholder|spacer|pixel|blank/i.test(src)) {
              return src;
            }
          }
        }
        return '';
      }, href).catch(() => '');
      if (image) image = resolveUrl(baseUrl, image);
    }

    const text = await it.innerText().catch(() => '');

    // Use comprehensive price extraction with ALL methods
    let price = '';
    if (page) {
      price = await extractPriceAllMethods(it, page, baseUrl, pagePriceCache);
    }
    // Fallback to legacy extraction if comprehensive didn't find anything
    if (!price) {
      price = await extractBestPriceAsync(it, text);
    }

    const snippet = await extractBestSnippetAsync(it, text);
    // Extract listing-level enrichment signals (rating, availability)
    const listingSignals = await extractListingSignals(it);
    // Extract additional per-card metadata (brand, sku, category, description, etc.)
    const cardMeta = await extractCardMetadata(it);
    const entity = normalizeEntityOutput({
      title, url: href, price, image,
      snippet: snippet || cardMeta.description,
      description: cardMeta.description || snippet,
      brand: cardMeta.brand,
      sku: cardMeta.sku,
      category: cardMeta.category,
      author: cardMeta.author,
      date: cardMeta.date,
      rating: listingSignals.rating ? `${listingSignals.rating.value}/${listingSignals.rating.bestRating}` : '',
      reviewCount: listingSignals.reviewCount || 0,
      availability: listingSignals.availability,
    }, baseUrl);
    // Require a meaningful title — skip junk nav text like "Skip to Content"
    if (entity.title && isMeaningfulTitle(entity.title) && !isJunkBannerText(entity.title)) {
      raw.push(entity);
    }
  }
  // Deduplicate and filter by quality
  const deduped = deduplicateEntities(raw);
  // Remove entities that score too low (just noise)
  return deduped.filter((e) => entityQualityScore(e) >= 3);
}

async function extractListingEntities(page: Page, pagePriceCache?: Map<string, string>) {
  const baseUrl = page.url();

  // Build price cache from structured data, Shopify API, meta tags, etc.
  const priceCache = pagePriceCache || await buildPagePriceCache(page, baseUrl);

  // Priority pass: find product containers by walking UP from price elements
  // Only consider parents that contain BOTH a price AND a title/image (real product cards)
  const priceContainerSel = await page.evaluate(() => {
    const priceEls = document.querySelectorAll(
      '[class*="price"], [itemprop="price"], [data-price], [data-product-price], [data-sale-price]'
    );
    if (priceEls.length < 2) return null;

    const parentSignatures = new Map<string, { selector: string; count: number; hasContent: boolean }>();
    for (const pe of Array.from(priceEls)) {
      let el: Element | null = pe.parentElement;
      for (let depth = 0; el && depth < 8; depth++, el = el.parentElement) {
        // Skip body/html
        if (el.tagName === 'BODY' || el.tagName === 'HTML') break;
        const classes = Array.from(el.classList).sort().join('.');
        const key = `${el.tagName}.${classes}`;
        const entry = parentSignatures.get(key);
        // Check if this container has both title-like and image content
        const hasTitle = !!(
          el.querySelector('h1,h2,h3,h4,h5,h6,[class*="title"],[class*="name"],a[href]')
        );
        const hasImage = !!(
          el.querySelector('img,[style*="background"]')
        );
        const hasContent = hasTitle && hasImage;
        if (entry) {
          entry.count++;
          if (hasContent) entry.hasContent = true;
        } else {
          const tagLower = el.tagName.toLowerCase();
          const sel = classes ? `${tagLower}.${classes.split('.').join('.')}` : tagLower;
          parentSignatures.set(key, { selector: sel, count: 1, hasContent: hasContent });
        }
      }
    }

    // Prefer containers that have content (title + image) inside them
    // Among those, pick the one with count closest to the number of price elements
    const targetCount = priceEls.length;
    let bestSel = '';
    let bestScore = -1;
    for (const [, { selector, count, hasContent }] of parentSignatures) {
      if (count < 3) continue;
      // Score: prefer containers with content; penalize counts too far from target
      let score = count;
      if (hasContent) score += 1000; // strongly prefer containers with title+image
      // Penalize if count is way more than price elements (picking too-generic parents)
      if (count > targetCount * 2) score -= 500;
      if (score > bestScore) {
        bestScore = score;
        bestSel = selector;
      }
    }
    return bestSel || null;
  });

  if (priceContainerSel) {
    const items = await page.$$(priceContainerSel);
    if (items.length >= 3) {
      const results = await extractEntitiesFromHandles(items, baseUrl, page, priceCache);
      if (results.length >= 2) return results;
    }
  }

  // Ecommerce specific: prefer full product card containers (li/div that have img + text + price)
  const smartEcomSel = await page.evaluate(() => {
    // Try specific known selectors first, but validate they contain real content
    const candidates = [
      'li[class*="product"]',
      '.product-card', '[class*="product-card"]',
      '.product-item-info', '[class*="product-item-info"]',
      '.product-tile', '[class*="product-tile"]',
      '.product-grid-item', '[class*="product-grid-item"]',
      '[data-product]',
    ];
    for (const sel of candidates) {
      const els = document.querySelectorAll(sel);
      if (els.length < 3) continue;
      // Validate: at least half should have an image and some text
      let valid = 0;
      const sample = Array.from(els).slice(0, Math.min(10, els.length));
      for (const el of sample) {
        const hasImg = !!el.querySelector('img');
        const text = (el.textContent || '').trim();
        if (hasImg && text.length > 20) valid++;
      }
      if (valid >= sample.length * 0.5) return sel;
    }
    return null;
  });

  if (smartEcomSel) {
    const items = await page.$$(smartEcomSel);
    if (items.length >= 3) {
      const results = await extractEntitiesFromHandles(items, baseUrl, page, priceCache);
      if (results.length >= 2) return results;
    }
  }

  // Fallback: broad ecommerce selectors
  const ecommerceSel = [
    '.product-card', '.product-item', '.product-grid-item', '.product-card-wrapper',
    '[class*="product-card"]', '[class*="product-item"]', '[class*="product-grid"]',
    '.grid__item [class*="card"]',
    'li[class*="product"]',
    '[data-product-id]', '[data-product]',
  ].join(', ');
  const ecomItems = await page.$$(ecommerceSel);
  if (ecomItems.length >= 3) {
    const results = await extractEntitiesFromHandles(ecomItems, baseUrl, page, priceCache);
    if (results.length >= 2) return results;
  }

  // Repeated-class heuristic
  const signatures = await detectListingSignature(page);
  for (const sig of signatures.slice(0, 5)) {
    const [tag, classes] = sig.split('.', 2);
    const sel = `${tag.toLowerCase()}${classes ? '.' + classes.replace(/\./g, '.') : ''}`;
    const items = await page.$$(sel);
    if (items.length < 4) continue;
    const results = await extractEntitiesFromHandles(items, baseUrl, page, priceCache);
    if (results.length >= 3) return results;
  }

  // Common listing selectors fallback
  const fallbackSel = '.card, .item, .product, .result, [class*="card"], [class*="item"], [class*="product"], [class*="result"]';
  const fallbackItems = await page.$$(fallbackSel);
  if (fallbackItems.length >= 4) {
    const results = await extractEntitiesFromHandles(fallbackItems, baseUrl, page, priceCache);
    if (results.length >= 3) return results;
  }

  // Try <a> tags that contain both an image and text
  const linkCards = await page.$$('a[href]');
  if (linkCards.length >= 4) {
    const validCards: ElementHandle[] = [];
    for (const lc of linkCards) {
      const hasImg = await lc.$('img').catch(() => null);
      const text = await lc.innerText().catch(() => '');
      if (hasImg && text.trim().length >= 10) validCards.push(lc);
    }
    if (validCards.length >= 3) {
      const results = await extractEntitiesFromHandles(validCards, baseUrl, page, priceCache);
      if (results.length >= 3) return results;
    }
  }

  return [];
}

async function extractProductEntity(page: Page, schema: any, meta: any) {
  const baseUrl = page.url();

  // Primary: JSON-LD Product
  const product = (schema.jsonld || []).find((j: any) => {
    const t = j?.['@type'];
    if (Array.isArray(t)) return t.map((x: string) => x.toLowerCase()).includes('product');
    return String(t || '').toLowerCase() === 'product';
  });
  if (product) return normalizeJsonLdProduct(product, baseUrl, meta);

  // Secondary: Microdata Product
  const microdataProduct = await page.$('[itemscope][itemtype*="Product"]').catch(() => null);
  if (microdataProduct) {
    const mdTitle = await microdataProduct.$eval('[itemprop="name"]', (e: any) => e?.innerText?.trim?.()).catch(() => '');
    const mdPrice = await microdataProduct.$eval('[itemprop="price"]', (e: any) => e?.innerText?.trim?.() || e?.getAttribute?.('content')).catch(() => '');
    const mdImg = await microdataProduct.$eval('[itemprop="image"]', (e: any) => e?.getAttribute?.('src') || e?.getAttribute?.('content')).catch(() => '');
    const mdDesc = await microdataProduct.$eval('[itemprop="description"]', (e: any) => e?.innerText?.trim?.()).catch(() => '');
    if (mdTitle || mdPrice) {
      return {
        title: mdTitle || meta.title,
        description: mdDesc || meta.description,
        price: mdPrice,
        image: mdImg ? resolveUrl(baseUrl, mdImg) : '',
      };
    }
  }

  // Build page-level price cache for comprehensive extraction
  let pagePriceCache: Map<string, string>;
  try {
    pagePriceCache = await buildPagePriceCache(page, baseUrl);
  } catch {
    pagePriceCache = new Map();
  }

  // Use the main content area as the element handle for extractPriceAllMethods
  const mainEl = await page.$('main, article, [role="main"], .main-content, #content, #main, .product, [class*="product"], body').catch(() => null);
  let price = '';
  if (mainEl) {
    price = await extractPriceAllMethods(mainEl, page, baseUrl, pagePriceCache);
  }

  // If still no price, try the page meta price from cache
  if (!price && pagePriceCache.has('__page_meta_price__')) {
    price = pagePriceCache.get('__page_meta_price__')!;
  }

  // No structured data (JSON-LD/Microdata) AND no price found — this isn't a product page.
  // Don't fabricate a product from generic page metadata (e.g. homepage OG tags).
  if (!price) return null;

  // Fallback: image cascade — comprehensive multi-source
  let img = '';

  // 1. OG image (most reliable for single-product pages)
  if (meta?.og?.['og:image']) {
    img = meta.og['og:image'];
  }

  // 2. itemprop="image" (structured data)
  if (!img) {
    img = await page.$eval('[itemprop="image"]', (el: any) => {
      if (el.tagName === 'IMG') {
        return el.getAttribute('data-src') || el.getAttribute('data-lazy-src')
          || el.getAttribute('data-original') || el.getAttribute('src')
          || el.getAttribute('content') || '';
      }
      return el.getAttribute('src') || el.getAttribute('content') || el.getAttribute('href') || '';
    }).catch(() => '');
  }

  // 3. Product-scoped main image (largest image in product container)
  if (!img) {
    img = await page.evaluate(() => {
      const container = document.querySelector(
        '.product, [class*="product-image"], [class*="product-media"], [class*="product-photo"], ' +
        '[class*="gallery"], [class*="main-image"], [class*="featured-image"], ' +
        'main, article, [role="main"]'
      ) || document.body;
      const imgs = container.querySelectorAll('img');
      let best = '';
      let bestArea = 0;
      for (const img of Array.from(imgs) as HTMLImageElement[]) {
        const src = img.getAttribute('data-src') || img.getAttribute('data-lazy-src')
          || img.getAttribute('data-original') || img.getAttribute('data-zoom-image')
          || img.getAttribute('data-full-size-image-url') || img.getAttribute('src') || '';
        if (!src || src.startsWith('data:') || /placeholder|spacer|pixel|blank|logo|icon/i.test(src)) continue;
        const w = img.naturalWidth || parseInt(img.getAttribute('width') || '0', 10);
        const h = img.naturalHeight || parseInt(img.getAttribute('height') || '0', 10);
        const area = (w || 200) * (h || 200); // default area for unknown dimensions
        if (area > bestArea) {
          bestArea = area;
          best = src;
        }
      }
      // Also check srcset
      if (!best) {
        for (const img of Array.from(imgs) as HTMLImageElement[]) {
          const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
          if (!srcset) continue;
          const parts = srcset.split(',').map(s => s.trim().split(/\s+/));
          parts.sort((a, b) => parseInt(b[1] || '0') - parseInt(a[1] || '0'));
          if (parts[0]?.[0] && !parts[0][0].startsWith('data:')) { best = parts[0][0]; break; }
        }
      }
      return best;
    }).catch(() => '');
  }

  // 4. Meta twitter:image
  if (!img) {
    img = await page.$eval('meta[name="twitter:image"], meta[property="twitter:image"]', (el: any) =>
      el.getAttribute('content') || ''
    ).catch(() => '');
  }

  // 5. First valid <picture> source
  if (!img) {
    img = await page.$eval('picture source[srcset]', (el: any) => {
      const srcset = el.getAttribute('srcset') || '';
      const parts = srcset.split(',').map((s: string) => s.trim().split(/\s+/));
      parts.sort((a: string[], b: string[]) => parseInt(b[1] || '0') - parseInt(a[1] || '0'));
      return parts[0]?.[0] || '';
    }).catch(() => '');
  }

  // Fallback: title cascade
  const title =
    meta?.og?.['og:title'] ||
    (await page.$eval('h1', (el: any) => el?.innerText?.trim?.()).catch(() => '')) ||
    (await page.$eval('[itemprop="name"]', (el: any) => el?.innerText?.trim?.()).catch(() => '')) ||
    meta.title;

  // Fallback: description cascade
  const description =
    meta?.og?.['og:description'] ||
    (await page.$eval('[itemprop="description"]', (el: any) => el?.innerText?.trim?.()).catch(() => '')) ||
    (await page.$eval('meta[name="description"]', (el: any) => el?.getAttribute?.('content')).catch(() => '')) ||
    (await page.$eval('main, article', (el: any) => (el?.innerText || '').trim().slice(0, 500)).catch(() => '')) ||
    meta.description;

  // Enrich with variants, ratings, reviews, specs
  const mainHandle = await page.$('main, article, [role="main"], .product, [class*="product"], body').catch(() => null);
  let enrichment: any = {};
  if (mainHandle) {
    try {
      const signals = await enrichProductSignals(mainHandle, page, schema.jsonld || []);
      enrichment = signals;
    } catch {}
  }

  return {
    title: title || meta.title,
    description: description || meta.description,
    price,
    image: img ? resolveUrl(baseUrl, img) : '',
    variants: enrichment.variants || [],
    rating: enrichment.rating ? `${enrichment.rating.value}/${enrichment.rating.bestRating}` : '',
    reviewCount: enrichment.rating?.reviewCount || 0,
    reviews: enrichment.reviews || [],
    availability: enrichment.availability || '',
    category: enrichment.category || '',
    specs: enrichment.specs || {},
  };
}

async function extractArticleEntity(page: Page, schema: any, meta: any) {
  const baseUrl = page.url();

  // Primary: JSON-LD Article
  const article = (schema.jsonld || []).find((j: any) => {
    const t = j?.['@type'];
    const types = Array.isArray(t) ? t.map((x: string) => x.toLowerCase()) : [String(t || '').toLowerCase()];
    return types.includes('article') || types.includes('newsarticle') || types.includes('blogposting');
  });
  if (article) return normalizeJsonLdArticle(article, baseUrl, meta);

  // Fallback: title cascade
  const title =
    meta?.og?.['og:title'] ||
    (await page.$eval('h1', (el: any) => el?.innerText?.trim?.()).catch(() => '')) ||
    (await page.title().catch(() => '')) ||
    meta.title;

  // Fallback: author cascade
  const author =
    (await page.$eval('[itemprop="author"]', (el: any) => el?.innerText?.trim?.() || el?.getAttribute?.('content')).catch(() => '')) ||
    (await page.$eval('meta[name="author"]', (el: any) => el?.getAttribute?.('content')).catch(() => '')) ||
    (await page.$eval('[class*="author"]', (el: any) => el?.innerText?.trim?.()).catch(() => '')) ||
    (await page.$eval('[rel="author"]', (el: any) => el?.innerText?.trim?.()).catch(() => '')) ||
    '';

  // Fallback: date cascade
  const date =
    (await page.$eval('[itemprop="datePublished"]', (el: any) => el?.getAttribute?.('content') || el?.getAttribute?.('datetime') || el?.innerText?.trim?.()).catch(() => '')) ||
    (await page.$eval('time[datetime]', (el: any) => el?.getAttribute?.('datetime')).catch(() => '')) ||
    (await page.$eval('meta[property="article:published_time"]', (el: any) => el?.getAttribute?.('content')).catch(() => '')) ||
    '';

  // Fallback: content — join paragraph text
  const paragraphs = await page.$$eval(
    'article p, main p, .post-content p, .entry-content p, .article-body p, p',
    (els) => els.map((e) => (e.textContent || '').trim()).filter(Boolean).slice(0, 40),
  );

  // Fallback: image cascade
  const imageRaw =
    meta?.og?.['og:image'] ||
    (await page.$eval('article img, main img', (img: any) => img.getAttribute('src') || img.getAttribute('data-src')).catch(() => '')) ||
    '';

  return {
    title: title || meta.title,
    author,
    date,
    description: meta.description || '',
    image: imageRaw ? resolveUrl(baseUrl, imageRaw) : '',
    paragraphs,
  };
}

async function extractFallbackContent(page: Page) {
  const headings = await page.$$eval('h1,h2,h3', (els) => els.map((el) => (el.textContent || '').trim()).filter(Boolean));
  const paragraphs = await page.$$eval('p', (els) => els.map((el) => (el.textContent || '').trim()).filter(Boolean).slice(0, 20));
  const tables = await page.$$eval('table', (ts) =>
    ts.map((t) => {
      const headers = Array.from(t.querySelectorAll('thead th')).map((th: any) => (th.textContent || '').trim());
      const rows = Array.from(t.querySelectorAll('tbody tr')).map((tr: any) => {
        const cells = Array.from(tr.querySelectorAll('td')).map((td: any) => (td.textContent || '').trim());
        const obj: any = {};
        if (headers.length === cells.length && headers.length) {
          headers.forEach((h, i) => (obj[h] = cells[i]));
        } else {
          obj.values = cells;
        }
        return obj;
      });
      return { headers, rows };
    })
  );
  return { headings, paragraphs, tables };
}

async function findNextPageUrl(page: Page, base: URL): Promise<string | null> {
  const relNext = await page.getAttribute('link[rel=next]', 'href').catch(() => null);
  if (relNext) {
    const url = normalizeUrl(base, relNext);
    if (url) return url;
  }
  const aRelNext = await page.getAttribute('a[rel=next]', 'href').catch(() => null);
  if (aRelNext) {
    const url = normalizeUrl(base, aRelNext);
    if (url) return url;
  }
  const selectors = [
    'a[aria-label="Next"]',
    'a[aria-label="next"]',
    'a[title*="Next" i]',
    'button[aria-label="Next"]',
    'button[title*="Next" i]'
  ];
  for (const sel of selectors) {
    const href = await page.$eval(sel, (el: any) => el.getAttribute?.('href') || el.getAttribute?.('data-href') || null).catch(() => null);
    if (href) {
      const url = normalizeUrl(base, href);
      if (url) return url;
    }
  }
  const textCandidates = ['Next', '»', '›', 'Older', 'Next ›', 'Next »'];
  for (const text of textCandidates) {
    const handle = await page.$(`a:has-text("${text}")`).catch(() => null);
    if (handle) {
      const href = await handle.getAttribute('href');
      if (href) {
        const url = normalizeUrl(base, href);
        if (url) return url;
      }
    }
  }
  return null;
}

async function maybeInfiniteScroll(page: Page, maxScrolls = 0) {
  if (!maxScrolls || maxScrolls <= 0) return;
  let prevHeight = await page.evaluate(() => document.body.scrollHeight).catch(() => 0);
  for (let i = 0; i < maxScrolls; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(800);
    const height = await page.evaluate(() => document.body.scrollHeight).catch(() => prevHeight);
    if (height <= prevHeight) break;
    prevHeight = height;
  }
}

type JsonLdProductMeta = {
  name: string;
  brand: string;
  sku: string;
  price: string;
  description: string;
  image: string;
  category: string;
  availability: string;
  rating: string;
};

function extractPageLevelJsonLdMeta(jsonLd: any[]): {
  brand: string;
  category: string;
  sku: string;
  author: string;
  date: string;
  description: string;
  products: JsonLdProductMeta[];
} {
  let brand = '';
  let category = '';
  let sku = '';
  let author = '';
  let date = '';
  let description = '';
  const products: JsonLdProductMeta[] = [];

  function processItem(item: any) {
    if (!item || typeof item !== 'object') return;
    const type = (item['@type'] || '').toString().toLowerCase();

    if (type === 'product' || type === 'offer') {
      const itemBrand = typeof item.brand === 'string' ? item.brand : (item.brand?.name || '');
      const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
      const itemPrice = offers?.price != null && offers?.price !== ''
        ? `${offers.priceCurrency || ''}${offers.priceCurrency ? ' ' : ''}${offers.price}`.trim()
        : (item.price != null ? String(item.price) : '');
      const itemAvail = offers?.availability
        ? offers.availability.toString().split('/').pop() || ''
        : '';
      const agg = item.aggregateRating;
      const itemRating = agg
        ? `${agg.ratingValue || ''}/${agg.bestRating || '5'}`
        : '';
      const imgRaw = item.image;
      let itemImage = '';
      if (typeof imgRaw === 'string') itemImage = imgRaw;
      else if (Array.isArray(imgRaw) && imgRaw.length > 0) itemImage = typeof imgRaw[0] === 'string' ? imgRaw[0] : (imgRaw[0]?.url || '');
      else if (imgRaw && typeof imgRaw === 'object') itemImage = imgRaw.url || imgRaw.contentUrl || '';

      products.push({
        name: item.name || item.headline || '',
        brand: itemBrand,
        sku: item.sku || '',
        price: itemPrice,
        description: (item.description || '').slice(0, 500),
        image: itemImage,
        category: typeof item.category === 'string' ? item.category : '',
        availability: itemAvail,
        rating: itemRating,
      });

      if (!brand && itemBrand) brand = itemBrand;
      if (!category && item.category && typeof item.category === 'string') category = item.category;
      if (!sku && item.sku) sku = item.sku;
      if (!description && item.description) description = item.description.slice(0, 500);
    }

    if (type === 'article' || type === 'newsarticle' || type === 'blogposting') {
      if (!author) {
        if (typeof item.author === 'string') author = item.author;
        else if (Array.isArray(item.author)) author = item.author.map((a: any) => typeof a === 'string' ? a : a?.name || '').filter(Boolean).join(', ');
        else if (item.author?.name) author = item.author.name;
      }
      if (!date && item.datePublished) date = item.datePublished;
      if (!description && item.description) description = item.description.slice(0, 500);
    }

    if (type === 'organization' || type === 'localbusiness') {
      if (!brand && item.name) brand = item.name;
    }

    // Recurse into @graph
    if (Array.isArray(item['@graph'])) {
      item['@graph'].forEach(processItem);
    }
    if (Array.isArray(item.itemListElement)) {
      item.itemListElement.forEach((li: any) => {
        if (li?.item) processItem(li.item);
        else processItem(li);
      });
    }
  }

  for (const ld of jsonLd) {
    if (Array.isArray(ld)) ld.forEach(processItem);
    else processItem(ld);
  }

  return { brand, category, sku, author, date, description, products };
}

export async function extractPageFlexible(page: Page, url: string, selectors?: Record<string, string>, interceptedPrices?: Map<string, string>) {
  // ─── Check for access-denied / bot block BEFORE heavy extraction ───
  const blockCheck = await detectAccessDenied(page);
  if (blockCheck.blocked) {
    const pageTitle = await page.title().catch(() => 'Access Denied');
    return deepSanitizeNulls({
      url,
      pageType: 'blocked',
      blocked: blockCheck,
      products: [],
      discovered: { images: [], links: [], textBlocks: [], jsonLd: [], microdata: [], apiResponses: [], items: [] },
      extracted: { titleCandidates: [{ value: pageTitle, source: 'document.title' }], priceCandidates: [], imageCandidates: [], descriptionCandidates: [] },
      meta: {
        title: pageTitle,
        description: `Blocked by ${blockCheck.provider || 'bot protection'}: ${blockCheck.reason}`,
        canonical: '',
        og: {},
        twitter: {},
        metaTags: [],
      },
      selectorsExtract: {},
    });
  }

  // ─── RAW DISCOVERY: Collect everything as found ───

  // 1. Discover all images (multi-source: img, data-src, srcset, background-image, noscript)
  const images = await page.evaluate((pageUrl: string) => {
    function toAbsolute(u: string, base: string): string {
      if (!u) return '';
      try {
        if (u.startsWith('//')) return 'https:' + u;
        return new URL(u, base).toString();
      } catch { return u; }
    }
    function getBestFromSrcset(srcset: string): string {
      if (!srcset) return '';
      try {
        const parts = srcset.split(',').map(s => s.trim().split(/\s+/));
        parts.sort((a, b) => parseInt(b[1] || '0') - parseInt(a[1] || '0'));
        return parts[0]?.[0] || '';
      } catch { return ''; }
    }
    function isValidImage(u: string): boolean {
      if (!u || u.startsWith('data:')) return false;
      const lower = u.toLowerCase();
      if (lower.endsWith('.svg')) return false;
      if (/logo|icon|placeholder|avatar|spacer|blank|pixel|tracking/i.test(lower)) return false;
      return true;
    }

    const found: { src: string; alt: string; source: string; width?: number; height?: number }[] = [];
    const seen = new Set<string>();
    function add(src: string, alt: string, source: string, w?: number, h?: number) {
      const abs = toAbsolute(src, pageUrl);
      if (abs && isValidImage(abs) && !seen.has(abs)) {
        seen.add(abs);
        found.push({ src: abs, alt, source, width: w, height: h });
      }
    }

    // img[src]
    document.querySelectorAll('img').forEach((img: any) => {
      const w = img.naturalWidth || parseInt(img.getAttribute('width') || '0', 10);
      const h = img.naturalHeight || parseInt(img.getAttribute('height') || '0', 10);
      const src = img.getAttribute('src') || '';
      if (src) add(src, img.getAttribute('alt') || '', 'img', w, h);
      // data-src, data-lazy-src, data-original
      for (const attr of ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-image']) {
        const v = img.getAttribute(attr);
        if (v) add(v, img.getAttribute('alt') || '', `img[${attr}]`, w, h);
      }
      // img srcset
      const srcset = img.getAttribute('srcset');
      if (srcset) {
        const best = getBestFromSrcset(srcset);
        if (best) add(best, img.getAttribute('alt') || '', 'img[srcset]', w, h);
      }
    });

    // source[srcset] inside <picture>
    document.querySelectorAll('source[srcset]').forEach((source: any) => {
      const best = getBestFromSrcset(source.getAttribute('srcset') || '');
      if (best) add(best, '', 'picture>source[srcset]');
    });

    // background-image from computed styles (scan visible elements only, limit scope)
    const mainContent = document.querySelector('main, article, [role="main"], .main-content, #content') || document.body;
    const candidates = mainContent.querySelectorAll('[style*="background"], [class*="hero"], [class*="banner"], [class*="bg-"], [class*="image"]');
    candidates.forEach((el: any) => {
      try {
        const bg = getComputedStyle(el).backgroundImage;
        const match = bg.match(/url\(["']?(.*?)["']?\)/);
        if (match?.[1]) add(match[1], '', 'background-image');
      } catch {}
    });

    // noscript fallback
    document.querySelectorAll('noscript').forEach((ns: any) => {
      const html = ns.innerHTML || '';
      const matches = html.matchAll(/src=["']([^"']+)["']/gi);
      for (const m of matches) {
        if (m[1]) add(m[1], '', 'noscript');
      }
    });

    return found;
  }, url).catch(() => []);

  // 2. Discover links — scored & filtered (no junk)
  const links = await page.evaluate((pageUrl: string) => {
    function toAbsolute(href: string, base: string): string {
      if (!href) return '';
      try {
        if (href.startsWith('//')) return 'https:' + href;
        return new URL(href, base).toString();
      } catch { return ''; }
    }

    // ── Hard filter: reject useless hrefs ──
    const JUNK_HREF_RE = /^(#|javascript:|mailto:|tel:|data:|blob:)|\/(cart|checkout|account|my-account|login|logout|signup|register|wishlist|compare|privacy|terms|cookie|gdpr|contact|about-us|faq|help|support|returns|refund|shipping-policy|sitemap\.xml)\b/i;
    const JUNK_TEXT_RE = /^(sign in|log ?in|sign up|register|cart|my cart|checkout|my account|wishlist|compare|contact us|help|faq|privacy|terms|cookie|subscribe|newsletter|follow us|download|close|menu|search)$/i;

    // ── URL pattern hints ──
    const PRODUCT_URL_RE = /\/(product|products|item|items|p|dp|gp|shop|buy|store)\//i;
    const CATEGORY_URL_RE = /\/(category|categories|collection|collections|department|departments|browse|catalog|cat|c)\//i;
    const PAGINATION_URL_RE = /[?&](page|p|pg|paged|offset|start)=\d|\/page\/\d/i;
    const SLUG_RE = /\/[a-z0-9]+(?:-[a-z0-9]+){3,}/i; // long slug = likely product

    // ── Scoring function ──
    function scoreLink(a: Element, absHref: string): number {
      let score = 0;
      const text = (a.textContent || '').trim();
      const href = absHref.toLowerCase();
      const cls = (a.getAttribute('class') || '').toLowerCase();
      const parentCls = (a.parentElement?.getAttribute('class') || '').toLowerCase();

      // Context: penalize nav/header/footer links
      if (a.closest('header, nav, footer, [role="navigation"], [class*="nav"], [class*="menu"], [class*="header"], [class*="footer"]')) score -= 5;

      // Context: boost links inside product containers
      if (a.closest('[class*="product"], [class*="item"], [class*="card"], [data-product-id], [data-product], [itemscope]')) score += 5;

      // Context: boost if near a price element
      const parent = a.parentElement;
      if (parent) {
        const nearPrice = parent.querySelector('[class*="price"], [itemprop="price"], [data-price]');
        if (nearPrice) score += 4;
        // Boost if near an image
        const nearImg = parent.querySelector('img');
        if (nearImg) score += 3;
      }

      // URL pattern signals
      if (PRODUCT_URL_RE.test(href)) score += 4;
      if (CATEGORY_URL_RE.test(href)) score += 3;
      if (PAGINATION_URL_RE.test(href)) score += 3;
      if (SLUG_RE.test(href)) score += 2;

      // Class/attribute signals
      if (/product|item|card/i.test(cls)) score += 3;
      if (/product|item|card/i.test(parentCls)) score += 2;
      if (a.getAttribute('data-product-id') || a.getAttribute('data-product')) score += 5;

      // rel="next" = pagination
      if (a.getAttribute('rel') === 'next' || a.getAttribute('rel') === 'prev') score += 4;

      // Penalize junk text
      if (JUNK_TEXT_RE.test(text)) score -= 10;
      if (text.length < 3) score -= 2;

      return score;
    }

    type ScoredLink = { href: string; text: string; score: number; type: 'product' | 'category' | 'pagination' | 'content' };
    const results: ScoredLink[] = [];
    const seen = new Set<string>();

    for (const a of Array.from(document.querySelectorAll('a[href]'))) {
      const rawHref = a.getAttribute('href') || '';
      if (!rawHref || rawHref === '#' || JUNK_HREF_RE.test(rawHref)) continue;

      const absHref = toAbsolute(rawHref, pageUrl);
      if (!absHref || seen.has(absHref)) continue;
      seen.add(absHref);

      const text = (a.textContent || '').trim().slice(0, 200);
      if (JUNK_TEXT_RE.test(text)) continue;

      const s = scoreLink(a, absHref);
      if (s < -3) continue; // deep junk, skip entirely

      // Classify
      let type: ScoredLink['type'] = 'content';
      const lower = absHref.toLowerCase();
      if (PAGINATION_URL_RE.test(lower) || a.getAttribute('rel') === 'next' || a.getAttribute('rel') === 'prev') {
        type = 'pagination';
      } else if (PRODUCT_URL_RE.test(lower) || SLUG_RE.test(lower) || s >= 5) {
        type = 'product';
      } else if (CATEGORY_URL_RE.test(lower)) {
        type = 'category';
      }

      results.push({ href: absHref, text, score: s, type });
    }

    // Sort by score descending
    results.sort((a, b) => b.score - a.score);
    return results;
  }, url).catch(() => []);

  // 3. Discover text blocks (from main content, skip nav/footer/header)
  const textBlocks = await page.evaluate(() => {
    const main = document.querySelector('main, article, [role="main"], .main-content, #content') || document.body;
    const blocks: { tag: string; text: string }[] = [];
    main.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,td,th,blockquote,figcaption').forEach((el: any) => {
      if (el.closest('header, footer, nav, script, style, noscript')) return;
      const text = (el.textContent || '').trim();
      if (text.length >= 4) {
        blocks.push({ tag: el.tagName.toLowerCase(), text: text.slice(0, 500) });
      }
    });
    return blocks;
  }).catch(() => []);

  // 4. JSON-LD (raw — no reshaping)
  const jsonLd = await page.$$eval('script[type="application/ld+json"]', (els) =>
    els.map((el) => {
      try { return JSON.parse(el.textContent || ''); } catch { return null; }
    }).filter(Boolean)
  ).catch(() => []);

  // 5. API responses captured (from interceptor)
  const apiResponses = interceptedPrices ? Array.from(interceptedPrices.entries()).map(([name, price]) => ({ name, price })) : [];

  // 6. Meta tags (OG, Twitter, standard — as discovered)
  const og: Record<string, string> = Object.fromEntries(
    await page.$$eval('meta[property^="og:"]', (ms) =>
      ms.map((m) => [m.getAttribute('property')!, m.getAttribute('content') || ''])
    ).catch(() => [])
  );
  const twitter: Record<string, string> = Object.fromEntries(
    await page.$$eval('meta[name^="twitter:"]', (ms) =>
      ms.map((m) => [m.getAttribute('name')!, m.getAttribute('content') || ''])
    ).catch(() => [])
  );
  const metaTags = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('meta[name], meta[property]')).map((m: any) => ({
      name: m.getAttribute('name') || m.getAttribute('property') || '',
      content: m.getAttribute('content') || '',
    }));
  }).catch(() => []);

  const pageTitle = await page.title().catch(() => '');
  const canonical = await page.$eval('link[rel="canonical"]', (el) => (el as HTMLLinkElement).href).catch(() => '');

  // 7. Microdata (raw)
  const microdata = await page.$$eval('[itemscope]', (scopes) =>
    scopes.filter(s => !s.parentElement?.closest('[itemscope]')).map(scope => {
      const obj: any = {};
      const type = scope.getAttribute('itemtype') || '';
      obj.type = type.split('/').pop() || '';
      const props: any = {};
      scope.querySelectorAll('[itemprop]').forEach((p: any) => {
        const name = p.getAttribute('itemprop') || '';
        if (!name) return;
        let val: any = (p.getAttribute('content') || p.getAttribute('href') || p.getAttribute('src') || p.textContent || '').trim();
        if (props[name]) props[name] = ([] as any[]).concat(props[name], val);
        else props[name] = val;
      });
      obj.props = props;
      return obj;
    })
  ).catch(() => []);

  // ─── EXTRACTED CANDIDATES (multi-source, no forced final value) ───

  // Build page price cache for candidate extraction
  let pagePriceCache: Map<string, string>;
  try {
    pagePriceCache = await buildPagePriceCache(page, url, interceptedPrices);
  } catch {
    pagePriceCache = new Map();
  }

  // Title candidates
  const titleCandidates: { value: string; source: string }[] = [];
  const h1 = await page.$eval('h1', (el: any) => (el.textContent || '').trim()).catch(() => '');
  if (h1) titleCandidates.push({ value: h1, source: 'dom:h1' });
  if (og['og:title']) titleCandidates.push({ value: og['og:title'], source: 'meta:og:title' });
  if (pageTitle && !titleCandidates.some(t => t.value === pageTitle)) titleCandidates.push({ value: pageTitle, source: 'document.title' });
  for (const ld of jsonLd) {
    const name = ld?.name || ld?.headline;
    if (name && !titleCandidates.some(t => t.value === name)) {
      titleCandidates.push({ value: name, source: 'json-ld' });
    }
  }

  // Price candidates
  const priceCandidates: { value: string; source: string }[] = [];
  // From price cache (JSON-LD, microdata, meta, Shopify, API)
  for (const [key, val] of pagePriceCache) {
    if (key === '__page_meta_price__') {
      priceCandidates.push({ value: val, source: 'meta:product:price' });
    } else {
      priceCandidates.push({ value: val, source: 'structured-data' });
    }
  }
  // From DOM selectors
  const domPriceSelectors = ['.price', '[itemprop="price"]', '[class*="price"]', '[data-price]'];
  for (const sel of domPriceSelectors) {
    const text = await page.$eval(sel, (e: any) => e.getAttribute('content') || e.getAttribute('data-price') || (e.textContent || '').trim()).catch(() => '');
    if (text) {
      const existing = priceCandidates.find(p => p.value === text);
      if (!existing) priceCandidates.push({ value: text, source: `dom:${sel}` });
    }
  }

  // Image candidates (top images from discovery, scored by size)
  const imageCandidates = images
    .sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)))
    .slice(0, 20)
    .map(img => ({ value: img.src, source: img.source, alt: img.alt }));

  // Description candidates
  const descCandidates: { value: string; source: string }[] = [];
  const ogDesc = og['og:description'];
  if (ogDesc) descCandidates.push({ value: ogDesc, source: 'meta:og:description' });
  const metaDesc = await page.$eval('meta[name="description"]', (el: any) => el.getAttribute('content') || '').catch(() => '');
  if (metaDesc && metaDesc !== ogDesc) descCandidates.push({ value: metaDesc, source: 'meta:description' });
  for (const ld of jsonLd) {
    const desc = ld?.description;
    if (desc && !descCandidates.some(d => d.value === desc)) {
      descCandidates.push({ value: desc, source: 'json-ld' });
    }
  }

  // ─── LISTING DETECTION (keep entity extraction for product listings) ───
  // Still extract entities for listings, but present them as discovered items, not forced structure
  let discoveredItems: any[] = [];
  const schema = { jsonld: jsonLd, microdata, og, twitter };
  let pageType = guessPageType(schema);

  if (pageType === 'unknown') {
    try {
      const list = await extractListingEntities(page, pagePriceCache);
      if (list.length >= 2) {
        pageType = 'listing';
        discoveredItems = list;
      }
    } catch {
      try {
        await waitForDynamicContent(page, { scrolls: 1 }).catch(() => {});
        const list = await extractListingEntities(page, pagePriceCache);
        if (list.length >= 2) {
          pageType = 'listing';
          discoveredItems = list;
        }
      } catch {}
    }
  }

  if (pageType === 'product') {
    try {
      const entity = await extractProductEntity(page, schema, { title: pageTitle, description: metaDesc || ogDesc || '', og, canonical });
      if (entity) discoveredItems = [entity];
    } catch {}
  } else if (pageType === 'article') {
    try {
      const entity = await extractArticleEntity(page, schema, { title: pageTitle, description: metaDesc || ogDesc || '', og, canonical });
      discoveredItems = [entity];
    } catch {}
  }

  // Enrich items with page-level metadata to fill gaps
  const meta = { title: pageTitle, description: metaDesc || ogDesc || '', og, canonical };
  discoveredItems = discoveredItems.map((e) => enrichEntity(e, meta, url));

  // Extract page-level brand, category, and product details from JSON-LD to fill gaps
  const pageLevelJsonLdMeta = extractPageLevelJsonLdMeta(jsonLd);

  // Enrich each item with JSON-LD page-level metadata and microdata
  for (const item of discoveredItems) {
    // Fill from JSON-LD page-level data
    if (!item.brand && pageLevelJsonLdMeta.brand) item.brand = pageLevelJsonLdMeta.brand;
    if (!item.category && pageLevelJsonLdMeta.category) item.category = pageLevelJsonLdMeta.category;
    if (!item.sku && pageLevelJsonLdMeta.sku) item.sku = pageLevelJsonLdMeta.sku;
    if (!item.author && pageLevelJsonLdMeta.author) item.author = pageLevelJsonLdMeta.author;
    if (!item.date && pageLevelJsonLdMeta.date) item.date = pageLevelJsonLdMeta.date;
    if (!item.description && pageLevelJsonLdMeta.description) item.description = pageLevelJsonLdMeta.description;

    // Try to match specific JSON-LD product to this item by title
    const titleKey = (item.title || '').toLowerCase().trim();
    if (titleKey && pageLevelJsonLdMeta.products.length > 0) {
      const matched = pageLevelJsonLdMeta.products.find((p) => {
        const pName = (p.name || '').toLowerCase().trim();
        return pName && (pName.includes(titleKey) || titleKey.includes(pName));
      });
      if (matched) {
        if (!item.brand && matched.brand) item.brand = matched.brand;
        if (!item.sku && matched.sku) item.sku = matched.sku;
        if (!item.price && matched.price) item.price = matched.price;
        if (!item.description && matched.description) item.description = matched.description;
        if (!item.image && matched.image) item.image = resolveUrl(url, matched.image);
        if (!item.category && matched.category) item.category = matched.category;
        if (!item.availability && matched.availability) item.availability = matched.availability;
        if (!item.rating && matched.rating) item.rating = matched.rating;
      }
    }

    // Fill from microdata
    if (microdata.length > 0) {
      for (const md of microdata) {
        if (!md?.props) continue;
        const mdName = (md.props.name || '').toLowerCase().trim();
        if (titleKey && mdName && (mdName.includes(titleKey) || titleKey.includes(mdName))) {
          if (!item.brand && md.props.brand) item.brand = typeof md.props.brand === 'string' ? md.props.brand : '';
          if (!item.sku && md.props.sku) item.sku = md.props.sku;
          if (!item.description && md.props.description) item.description = md.props.description;
          if (!item.availability && md.props.availability) item.availability = typeof md.props.availability === 'string' ? md.props.availability.split('/').pop() || '' : '';
          break;
        }
      }
    }
  }

  // Final price fill from cache
  for (const item of discoveredItems) {
    if (item.price) continue;
    const titleKey = (item.title || '').toLowerCase().trim();
    if (titleKey && pagePriceCache.has(titleKey)) {
      item.price = pagePriceCache.get(titleKey);
      continue;
    }
    for (const [key, val] of pagePriceCache) {
      if (key === '__page_meta_price__') continue;
      if (titleKey && (key.includes(titleKey) || titleKey.includes(key))) {
        item.price = val;
        break;
      }
    }
    if (!item.price && pagePriceCache.has('__page_meta_price__')) {
      item.price = pagePriceCache.get('__page_meta_price__');
    }
  }

  // Custom selectors extraction (if provided)
  let selectorsExtract: Record<string, any> = {};
  if (selectors) {
    try {
      const extracted = await extractBySelectors(page, selectors);
      selectorsExtract = extracted?.[0] || {};
    } catch {}
  }

  // ─── UPDATE CRAWL STATUS COUNTERS ───
  const pricesWithValues = discoveredItems.filter(i => !!i.price).length + priceCandidates.length;
  _status.imagesFound += images.length;
  _status.pricesFound += pricesWithValues;
  _status.productsFound += discoveredItems.length;
  _status.apiResponsesCaptured += apiResponses.length;
  _status.jsonLdFound += jsonLd.length;

  // ─── RAW DISCOVERY OUTPUT — no artificial hierarchy ───
  const products = normalizeToProducts(
    discoveredItems,
    { title: pageTitle, description: metaDesc || ogDesc || '', canonical, og },
    url,
    pageType,
  );

  return deepSanitizeNulls({
    url,
    pageType,
    products,

    discovered: {
      images,
      links,
      textBlocks,
      jsonLd,
      microdata,
      apiResponses,
      items: discoveredItems,
    },

    extracted: {
      titleCandidates,
      priceCandidates,
      imageCandidates,
      descriptionCandidates: descCandidates,
    },

    meta: {
      title: pageTitle,
      description: metaDesc || ogDesc || '',
      canonical,
      og,
      twitter,
      metaTags,
    },

    selectorsExtract,
  });
}

export async function crawlSite(opts: CrawlOptions) {
  const {
    startUrl,
    selectors,
    maxPages = 50,
    maxDepth = 3,
    sameOriginOnly = true,
    includePathRegex,
    excludePathRegex,
    delayMs = 0,
    maxScrolls = 0,
  } = opts;

  resetStatus(startUrl);

  const origin = new URL(startUrl);
  const includeRe = includePathRegex ? new RegExp(includePathRegex) : null;
  const excludeRe = excludePathRegex ? new RegExp(excludePathRegex) : null;

  const engine = new ScraperEngine();
  await engine.init();
  _activeEngine = engine;

  // Use stealth page from the start for stronger anti-detection
  let page = await engine.newStealthPage(1);
  _activePage = page;
  let consecutiveBlocks = 0;

  // Set up API price interception BEFORE any navigation
  let priceInterception = setupPriceInterception(page);

  const queue: { url: string; depth: number }[] = [{ url: startUrl, depth: 0 }];
  const visited = new Set<string>();

  try {
  while (queue.length && visited.size < maxPages && !_stopRequested) {
    _status.queueLength = queue.length;
    const { url, depth } = queue.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);

    try {
      if (_stopRequested) break;
      // Add a base delay between requests to appear human-like
      if (_status.pagesVisited > 0) {
        const baseDelay = delayMs || 500;
        const jitter = Math.random() * 1000;
        const total = baseDelay + jitter;
        const slices = Math.ceil(total / 100);
        for (let i = 0; i < slices && !_stopRequested; i++) {
          await sleep(Math.min(100, total - i * 100));
        }
        if (_stopRequested) break;
      }

      const response = await withRetry(
        () => page.goto(url, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
          referer: _status.lastVisitedUrl || `https://www.google.com/search?q=${encodeURIComponent(origin.hostname)}`,
        }),
        { retries: 2, label: `goto ${url}` },
      );
      const httpStatus = response?.status() ?? 0;

      // Wait a short extra time for dynamic content, but don't hang
      await page.waitForLoadState('networkidle').catch(() => {});
      await waitForDynamicContent(page, { scrolls: 2 }).catch(() => {});

      // Check for access-denied — HTTP status or page content
      let isBlocked = httpStatus === 403 || httpStatus === 503 || httpStatus === 429;
      if (!isBlocked) {
        const blockCheck = await detectAccessDenied(page);
        isBlocked = blockCheck.blocked;
      }

      if (isBlocked) {
        consecutiveBlocks++;

        // If too many consecutive blocks, the site is heavily protected — back off
        if (consecutiveBlocks >= 3) {
          await sleep(10000 + Math.random() * 5000);
          // Create a fresh stealth context with higher evasion level
          await page.context().close().catch(() => {});
          page = await engine.newStealthPage(2);
          _activePage = page;
          priceInterception = setupPriceInterception(page);
        }

        // Retry this URL with delay
        await sleep(3000 + Math.random() * 3000);
        const retryResp = await page.goto(url, {
          waitUntil: 'domcontentloaded',
          timeout: 30_000,
          referer: `https://www.google.com/search?q=${encodeURIComponent(origin.hostname)}`,
        }).catch(() => null);
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(2000);

        const retryStatus = retryResp?.status() ?? 0;
        const recheck = await detectAccessDenied(page);
        if (recheck.blocked || retryStatus === 403 || retryStatus === 503 || retryStatus === 429) {
          _status.errorsCount += 1;

          // If 5+ consecutive blocks, stop crawl — site is fully protected
          if (consecutiveBlocks >= 5) {
            break;
          }
          continue;
        }
      }

      // Successful page — reset consecutive block counter
      consecutiveBlocks = 0;
      _status.lastVisitedUrl = url;
      _status.pagesVisited += 1;
      tickElapsed();
      process.stdout.write(`\r[crawl] Pages: ${_status.pagesVisited} | Queue: ${queue.length} | Saved: ${_status.savedToDb} | Errors: ${_status.errorsCount}`);

      await maybeInfiniteScroll(page, maxScrolls);

      // Extract links BEFORE heavy metadata extraction so crawl queue grows even if extraction fails
      if (depth < maxDepth) {
        try {
          const hrefs = await page.$$eval('a[href]', (as) => {
            const JUNK_RE = /^(#|javascript:|mailto:|tel:|data:|blob:)|\/(cart|checkout|account|my-account|login|logout|signup|register|wishlist|compare|privacy|terms|cookie|gdpr|contact|about-us|faq|help|support|returns|refund|shipping-policy|sitemap\.xml)\b/i;
            return as
              .map((a) => (a as HTMLAnchorElement).getAttribute('href') || '')
              .filter(h => h && !JUNK_RE.test(h));
          });
          for (const href of hrefs) {
            const abs = normalizeUrl(origin, href);
            if (!abs) continue;
            if (sameOriginOnly && new URL(abs).origin !== origin.origin) continue;
            if (includeRe && !includeRe.test(new URL(abs).pathname)) continue;
            if (excludeRe && excludeRe.test(new URL(abs).pathname + new URL(abs).search)) continue;
            if (!visited.has(abs)) {
              queue.push({ url: abs, depth: depth + 1 });
              _status.linksDiscovered += 1;
            }
          }
        } catch {}

        try {
          const nextUrl = await findNextPageUrl(page, origin);
          if (nextUrl && !visited.has(nextUrl)) {
            queue.push({ url: nextUrl, depth: depth + 1 });
          }
        } catch {}
      }

      const envelope = await extractPageFlexible(page, url, selectors, priceInterception.getPrices());

      await ScrapedData.create({
        website: origin.hostname.replace(/^www\./, ''),
        url,
        data: envelope,
        scrapeDate: new Date(),
      });
      _status.savedToDb += 1;

      if (delayMs > 0) await sleep(delayMs);
    } catch {
      if (_stopRequested) break;
      _status.errorsCount += 1;
    }
    if (_stopRequested) break;
  }
  } finally {
    _activePage = null;
    _activeEngine = null;
    try { await engine.close(); } catch {}
  }

  _status.status = _stopRequested ? 'stopped' : 'completed';
  tickElapsed();
  process.stdout.write(`\r[crawl] Done — Pages: ${_status.pagesVisited} | Saved: ${_status.savedToDb} | Errors: ${_status.errorsCount}\n`);
  return { ok: true, pagesVisited: _status.pagesVisited, linksDiscovered: _status.linksDiscovered };
}

export async function startCrawlBackground(opts: CrawlOptions) {
  if (_status.status === 'running') {
    return { ok: false, error: 'A crawl is already running' };
  }
  // Fire and forget
  setImmediate(async () => {
    try {
      await crawlSite(opts);
    } catch {
      _status.status = 'failed';
      _status.errorsCount += 1;
    }
  });
  return { ok: true };
}
