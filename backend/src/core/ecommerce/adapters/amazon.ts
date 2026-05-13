import type { Page } from 'playwright';
import type { EcommerceAdapter } from '../adapter';
import type { Product } from '../types';
import { absUrl, allTexts, firstAttr, firstText, parseFloatSafe, parseInteger, parsePrice, uniq } from '../adapter';

const ASIN_RE = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i;

function asinFromUrl(url: string): string | null {
  const m = url.match(ASIN_RE);
  return m ? m[1].toUpperCase() : null;
}

/** Strip Amazon URL down to the canonical /dp/<ASIN> form for dedup + cleaner storage. */
function canonicalizeAmazonUrl(url: string): string {
  try {
    const u = new URL(url);
    const asin = asinFromUrl(url);
    if (asin) return `${u.origin}/dp/${asin}`;
    return url;
  } catch {
    return url;
  }
}

const adapter: EcommerceAdapter = {
  name: 'amazon',
  hostnames: [
    'amazon.com', 'amazon.co.uk', 'amazon.ca', 'amazon.de', 'amazon.fr',
    'amazon.it', 'amazon.es', 'amazon.in', 'amazon.com.au', 'amazon.co.jp',
    'amazon.com.mx', 'amazon.com.br',
  ],

  productIdFromUrl: asinFromUrl,

  async prepareListing(page: Page) {
    // Amazon search results render server-side, but lazy-load images & sponsored
    // tiles. Scroll a little to flush them and to mimic human behaviour.
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page
      .waitForSelector('div.s-main-slot, div.s-search-results, [data-component-type="s-search-result"]', { timeout: 15_000 })
      .catch(() => {});
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 1500).catch(() => {});
      await page.waitForTimeout(400 + Math.random() * 300);
    }
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  },

  async extractListing(page: Page, currentUrl: string, pageNumber: number) {
    const links = await page.$$eval(
      [
        'div.s-main-slot div[data-component-type="s-search-result"] a.a-link-normal.s-no-outline',
        'div.s-main-slot div[data-component-type="s-search-result"] h2 a',
        'div.s-main-slot a.a-link-normal[href*="/dp/"]',
        'div.s-main-slot a.a-link-normal[href*="/gp/product/"]',
      ].join(','),
      (els) => els.map((el) => (el as HTMLAnchorElement).getAttribute('href') || '').filter(Boolean)
    ).catch(() => [] as string[]);

    const productUrls = uniq(
      links
        .map((href) => absUrl(href, currentUrl))
        .filter((u): u is string => !!u && /\/(dp|gp\/product|gp\/aw\/d)\//.test(u))
        .map((u) => canonicalizeAmazonUrl(u))
    );

    // Next page: prefer the explicit "Next" anchor, fall back to numbered pagination.
    let nextHref =
      (await firstAttr(page, [
        'a.s-pagination-next:not(.s-pagination-disabled)',
        'li.a-last:not(.a-disabled) a',
      ], 'href')) || null;

    if (!nextHref) {
      // Synthesize the next page param if pagination control isn't accessible.
      try {
        const u = new URL(currentUrl);
        u.searchParams.set('page', String(pageNumber + 1));
        // Only use the synthesized URL if Amazon already has a `page` param OR
        // the listing is clearly multi-page (>= 1 page of results found).
        if (productUrls.length > 0) nextHref = u.toString();
      } catch { /* ignore */ }
    } else {
      nextHref = absUrl(nextHref, currentUrl);
    }

    return {
      url: currentUrl,
      pageNumber,
      productUrls,
      nextUrl: nextHref || null,
    };
  },

  async extractProduct(page: Page, url: string): Promise<Product> {
    await page
      .waitForSelector('#productTitle, #titleSection, #ppd, #centerCol', { timeout: 20_000 })
      .catch(() => {});

    const title = await firstText(page, ['#productTitle', '#title', 'h1#title span', 'h1 span#productTitle']);

    const brand =
      (await firstText(page, [
        '#bylineInfo',
        'a#bylineInfo',
        'tr.po-brand td.po-break-word span',
        'div#brandBylineWrapper a',
      ])) || null;

    const currentPriceText = await firstText(page, [
      '#corePriceDisplay_desktop_feature_div span.a-price > span.a-offscreen',
      '#apex_desktop span.a-price > span.a-offscreen',
      'span.priceToPay span.a-offscreen',
      'span.a-price.aok-align-center span.a-offscreen',
      '#price_inside_buybox',
      '#newBuyBoxPrice',
    ]);
    const originalPriceText = await firstText(page, [
      'span.basisPrice span.a-offscreen',
      '#corePriceDisplay_desktop_feature_div span.a-text-price span.a-offscreen',
      'span.a-price.a-text-price span.a-offscreen',
      '#listPrice',
      '#priceblock_ourprice_lbl + span',
    ]);
    const current = parsePrice(currentPriceText);
    const original = parsePrice(originalPriceText);

    const ratingText = await firstText(page, [
      '#acrPopover .a-icon-alt',
      'span[data-hook="rating-out-of-text"]',
      '#averageCustomerReviews .a-icon-alt',
      'i.a-icon-star span.a-icon-alt',
    ]);
    const reviewCountText = await firstText(page, [
      '#acrCustomerReviewText',
      'a#acrCustomerReviewLink #acrCustomerReviewText',
      'span[data-hook="total-review-count"]',
    ]);

    const description =
      (await firstText(page, [
        '#productDescription',
        '#feature-bullets',
        '#aplus_feature_div',
        '#bookDescription_feature_div',
      ])) || null;

    const features = await allTexts(page, '#feature-bullets ul li:not(.aok-hidden) span.a-list-item');

    // Specifications can come from several different tables.
    const specifications = await page.evaluate(() => {
      const out: Record<string, string> = {};
      const sources = [
        '#productDetails_techSpec_section_1 tr',
        '#productDetails_detailBullets_sections1 tr',
        '#detailBullets_feature_div ul li',
        'table.prodDetTable tr',
        'table.a-keyvalue tr',
        '#poExpander tr',
      ];
      for (const sel of sources) {
        document.querySelectorAll(sel).forEach((row) => {
          const k = (row.querySelector('th, .a-text-bold, .label') as HTMLElement | null)?.innerText?.trim();
          const v = (row.querySelector('td, .value, span:not(.a-text-bold)') as HTMLElement | null)?.innerText?.trim();
          if (k && v && !out[k]) out[k] = v.replace(/\s+/g, ' ');
        });
      }
      return out;
    }).catch(() => ({} as Record<string, string>));

    const images = await page.evaluate(() => {
      const set = new Set<string>();
      const out: { url: string; alt: string | null }[] = [];
      // Hi-res image data lives in #imgTagWrapperId img[data-old-hires] or in the
      // colorImages block; we collect both for completeness.
      document.querySelectorAll<HTMLImageElement>('#altImages li.item img, #imageBlock img, #imgTagWrapperId img').forEach((img) => {
        const src = img.getAttribute('data-old-hires') || img.getAttribute('src') || '';
        // Upgrade Amazon thumbnails to a larger size when possible.
        const big = src.replace(/\._[A-Z0-9_,]+_\./, '.');
        if (big && !set.has(big)) {
          set.add(big);
          out.push({ url: big, alt: img.getAttribute('alt') || null });
        }
      });
      return out;
    }).catch(() => [] as { url: string; alt: string | null }[]);

    const availability = await firstText(page, [
      '#availability span',
      '#availability',
      '#outOfStock',
      '#exportsBuybox #availability',
    ]);

    const seller = await firstText(page, [
      '#sellerProfileTriggerId',
      '#merchant-info a',
      '#merchant-info',
      '#tabular-buybox div.tabular-buybox-text:nth-child(2) span',
    ]);

    const breadcrumbs = await page
      .$$eval('#wayfinding-breadcrumbs_feature_div ul li a, #nav-subnav a.nav-a', (els) =>
        els
          .map((el) => ({
            name: ((el as HTMLElement).innerText || el.textContent || '').trim(),
            url: (el as HTMLAnchorElement).getAttribute('href') || null,
          }))
          .filter((b) => b.name)
      )
      .catch(() => [] as { name: string; url: string | null }[]);

    const variants = await page
      .$$eval('#variation_color_name li, #variation_size_name li, #twister .a-button-text', (els) =>
        els
          .map((el) => {
            const root = el as HTMLElement;
            const dim =
              root.closest('#variation_color_name') ? 'color' :
              root.closest('#variation_size_name') ? 'size' :
              root.getAttribute('data-csa-c-content-id') || 'option';
            const value = (root.getAttribute('title') || root.innerText || '').replace(/^Click to select\s*/i, '').trim();
            return {
              type: String(dim),
              value,
              selected: root.classList.contains('swatch-list-item-selected') || root.getAttribute('aria-selected') === 'true',
            };
          })
          .filter((v) => v.value)
      )
      .catch(() => [] as { type: string; value: string; selected: boolean }[]);

    const inStockText = (availability || '').toLowerCase();
    const inStock = inStockText
      ? !/out of stock|currently unavailable|temporarily out of stock|unavailable/i.test(inStockText)
      : null;

    return {
      platform: 'amazon',
      productId: asinFromUrl(url),
      url: canonicalizeAmazonUrl(url),
      title,
      brand,
      price: {
        current: current.value,
        original: original.value,
        currency: current.currency || original.currency || 'USD',
        raw: current.raw,
      },
      rating: {
        value: parseFloatSafe(ratingText),
        count: parseInteger(reviewCountText),
        scale: 5,
      },
      description,
      features,
      specifications,
      images,
      availability: availability || null,
      inStock,
      seller: seller || null,
      variants,
      breadcrumbs,
      scrapedAt: new Date().toISOString(),
    };
  },
};

export default adapter;
