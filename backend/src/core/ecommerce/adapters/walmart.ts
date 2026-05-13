import type { Page } from 'playwright';
import type { EcommerceAdapter } from '../adapter';
import type { Product } from '../types';
import { absUrl, allTexts, firstAttr, firstText, parseFloatSafe, parseInteger, parsePrice, uniq } from '../adapter';

const ITEM_RE = /\/ip\/(?:[^/]+\/)?(\d{6,})/;

function itemIdFromUrl(url: string): string | null {
  const m = url.match(ITEM_RE);
  return m ? m[1] : null;
}

/**
 * Walmart hydrates large parts of the page from a Next.js __NEXT_DATA__ blob;
 * we read that whenever possible to maximise reliability, and fall back to
 * DOM selectors for fields that have stable markup.
 */
async function readNextData(page: Page): Promise<any | null> {
  try {
    return await page.evaluate(() => {
      const el = document.getElementById('__NEXT_DATA__');
      if (!el) return null;
      try { return JSON.parse(el.textContent || 'null'); } catch { return null; }
    });
  } catch {
    return null;
  }
}

const adapter: EcommerceAdapter = {
  name: 'walmart',
  hostnames: ['walmart.com', 'walmart.ca'],
  productIdFromUrl: itemIdFromUrl,

  async prepareListing(page: Page) {
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page
      .waitForSelector('div[data-testid="item-stack"], main [data-item-id], a[link-identifier], section[data-testid="search-results"]', { timeout: 15_000 })
      .catch(() => {});
    for (let i = 0; i < 5; i++) {
      await page.mouse.wheel(0, 1500).catch(() => {});
      await page.waitForTimeout(450 + Math.random() * 300);
    }
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  },

  async extractListing(page: Page, currentUrl: string, pageNumber: number) {
    const links = await page.$$eval(
      [
        'a[link-identifier][href*="/ip/"]',
        'main a[href*="/ip/"]',
        'div[data-testid="item-stack"] a[href*="/ip/"]',
      ].join(','),
      (els) => els.map((el) => (el as HTMLAnchorElement).getAttribute('href') || '').filter(Boolean)
    ).catch(() => [] as string[]);

    const productUrls = uniq(
      links
        .map((href) => absUrl(href, currentUrl))
        .filter((u): u is string => !!u && /\/ip\//.test(u))
        // Strip tracking query params for deduplication
        .map((u) => {
          try {
            const x = new URL(u);
            x.search = '';
            return x.toString();
          } catch { return u; }
        })
    );

    let nextHref =
      (await firstAttr(page, [
        'a[data-testid="NextPage"]',
        'a[aria-label="Next Page"]',
        'a[aria-label="Next"]',
      ], 'href')) || null;

    if (!nextHref && productUrls.length > 0) {
      try {
        const u = new URL(currentUrl);
        u.searchParams.set('page', String(pageNumber + 1));
        nextHref = u.toString();
      } catch { /* ignore */ }
    } else if (nextHref) {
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
      .waitForSelector('h1[itemprop="name"], h1#main-title, [data-testid="product-title"], main h1', { timeout: 20_000 })
      .catch(() => {});

    const next = await readNextData(page);
    const productData =
      next?.props?.pageProps?.initialData?.data?.product ??
      next?.props?.pageProps?.initialData?.data?.idml?.product ??
      null;

    const title =
      productData?.name ||
      (await firstText(page, ['h1[itemprop="name"]', 'h1#main-title', '[data-testid="product-title"]', 'main h1']));

    const brand =
      productData?.brand ||
      (await firstText(page, ['a[link-identifier="brandLink"]', '[itemprop="brand"]', '[data-testid="product-brand"]']));

    const currentRaw =
      productData?.priceInfo?.currentPrice?.priceString ||
      (await firstText(page, ['[itemprop="price"]', 'span[data-automation-id="product-price"] span', '[data-testid="price-wrap"] [itemprop="price"]', 'span[data-seo-id="hero-price"]']));
    const originalRaw =
      productData?.priceInfo?.wasPrice?.priceString ||
      (await firstText(page, ['span[data-automation-id="strike-price"]', '[data-testid="strikethrough-price"]', '.was-price']));
    const current = parsePrice(currentRaw);
    const original = parsePrice(originalRaw);

    const ratingValue =
      productData?.averageRating ??
      parseFloatSafe(await firstText(page, ['[data-testid="reviews-rating"]', 'span.rating-number', '.average-rating']));
    const reviewCount =
      productData?.numberOfReviews ??
      parseInteger(await firstText(page, ['[data-testid="reviews-count"]', 'a[itemprop="reviews"]', '.review-count']));

    const description =
      productData?.shortDescription ||
      productData?.longDescription ||
      (await firstText(page, [
        '[data-testid="product-description"]',
        'div#product-description-atf',
        'div[data-testid="ui-collapse"]',
        'section.about-product',
      ]));

    const features = uniq([
      ...(Array.isArray(productData?.shortDescriptionList) ? productData.shortDescriptionList : []),
      ...(await allTexts(page, '[data-testid="product-highlights"] li, ul.product-highlights li, ul.about-this-item li')),
    ].filter(Boolean));

    const specifications: Record<string, string> = {};
    const specsRaw = productData?.specifications || productData?.idml?.specifications;
    if (Array.isArray(specsRaw)) {
      for (const s of specsRaw) {
        const k = s?.name || s?.displayName;
        const v = s?.value;
        if (k && v) specifications[k] = String(v);
      }
    } else {
      const rows = await page.$$eval('table[data-testid="product-specifications"] tr, table.product-specs tr', (trs) =>
        trs.map((tr) => ({
          k: ((tr.querySelector('th, td:first-child') as HTMLElement | null)?.innerText || '').trim(),
          v: ((tr.querySelector('td:last-child') as HTMLElement | null)?.innerText || '').trim(),
        }))
      ).catch(() => [] as { k: string; v: string }[]);
      rows.forEach(({ k, v }) => { if (k && v) specifications[k] = v; });
    }

    let images: { url: string; alt: string | null }[] = [];
    if (Array.isArray(productData?.imageInfo?.allImages)) {
      images = productData.imageInfo.allImages
        .map((img: any) => ({ url: img?.url, alt: img?.altText || null }))
        .filter((i: any) => i.url);
    }
    if (images.length === 0) {
      images = await page
        .$$eval('img[data-testid="hero-image"], div[data-testid="hero-image-container"] img, ul[role="listbox"] img', (els) =>
          els.map((img) => ({
            url: (img as HTMLImageElement).src || img.getAttribute('data-src') || '',
            alt: img.getAttribute('alt') || null,
          })).filter((i) => i.url)
        )
        .catch(() => [] as { url: string; alt: string | null }[]);
    }

    const availabilityRaw =
      productData?.availabilityStatus ||
      (await firstText(page, ['[data-testid="fulfillment-add-to-cart"]', 'div.prod-ProductOffer-oosMsg', '[data-testid="oos-message"]']));
    const inStock =
      typeof productData?.availabilityStatus === 'string'
        ? /in[_\s-]?stock/i.test(productData.availabilityStatus)
        : availabilityRaw
          ? !/out of stock|unavailable|sold out/i.test(availabilityRaw)
          : null;

    const seller =
      productData?.sellerName ||
      (await firstText(page, ['[data-testid="seller-name"]', 'a[link-identifier="sellerName"]', '.seller-name']));

    const breadcrumbs = await page
      .$$eval('nav[aria-label="breadcrumb"] a, ol.breadcrumb a, [data-testid="breadcrumb"] a', (els) =>
        els
          .map((el) => ({
            name: ((el as HTMLElement).innerText || el.textContent || '').trim(),
            url: (el as HTMLAnchorElement).getAttribute('href') || null,
          }))
          .filter((b) => b.name)
      )
      .catch(() => [] as { name: string; url: string | null }[]);

    const variants: Product['variants'] = [];
    const variantData = productData?.variantsMap || productData?.variants;
    if (variantData && typeof variantData === 'object') {
      for (const v of Object.values<any>(variantData)) {
        if (Array.isArray(v?.variants)) {
          for (const opt of v.variants) {
            variants.push({
              type: String(opt?.name || 'option'),
              value: String(opt?.value || opt?.id || ''),
              selected: !!opt?.selected,
            });
          }
        } else if (v?.name && v?.value) {
          variants.push({ type: String(v.name), value: String(v.value), selected: !!v.selected });
        }
      }
    }

    return {
      platform: 'walmart',
      productId: itemIdFromUrl(url) || (productData?.usItemId ?? null),
      url,
      title: title || null,
      brand: brand || null,
      price: {
        current: current.value,
        original: original.value,
        currency: current.currency || original.currency || 'USD',
        raw: current.raw,
      },
      rating: {
        value: typeof ratingValue === 'number' ? ratingValue : parseFloatSafe(String(ratingValue ?? '')),
        count: typeof reviewCount === 'number' ? reviewCount : parseInteger(String(reviewCount ?? '')),
        scale: 5,
      },
      description: description || null,
      features,
      specifications,
      images,
      availability: availabilityRaw || null,
      inStock,
      seller: seller || null,
      variants,
      breadcrumbs,
      scrapedAt: new Date().toISOString(),
    };
  },
};

export default adapter;
