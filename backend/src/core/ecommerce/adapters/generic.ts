import type { Page } from 'playwright';
import type { EcommerceAdapter } from '../adapter';
import type { Product } from '../types';
import { absUrl, allTexts, firstAttr, firstText, parseFloatSafe, parseInteger, parsePrice, uniq } from '../adapter';

/**
 * Best-effort adapter for sites without a dedicated implementation.
 * Relies on schema.org / OpenGraph metadata and common selector patterns.
 */
const adapter: EcommerceAdapter = {
  name: 'generic',
  hostnames: [],
  matches: () => false, // never auto-selected; used only as explicit fallback

  async prepareListing(page: Page) {
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 1500).catch(() => {});
      await page.waitForTimeout(400);
    }
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  },

  async extractListing(page: Page, currentUrl: string, pageNumber: number) {
    const links = await page.$$eval('a[href]', (els) =>
      els.map((el) => (el as HTMLAnchorElement).getAttribute('href') || '').filter(Boolean)
    ).catch(() => [] as string[]);
    const productUrls = uniq(
      links
        .map((href) => absUrl(href, currentUrl))
        .filter((u): u is string => !!u && /\/(product|item|p|prod|products)\//i.test(u))
    );
    const nextHref =
      (await firstAttr(page, ['a[rel="next"]', 'a.next', 'a[aria-label="Next"]', 'li.next a'], 'href')) || null;
    return { url: currentUrl, pageNumber, productUrls, nextUrl: nextHref ? absUrl(nextHref, currentUrl) : null };
  },

  async extractProduct(page: Page, url: string): Promise<Product> {
    const ld = await page.evaluate(() => {
      const out: any[] = [];
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
        try {
          const v = JSON.parse(s.textContent || 'null');
          if (Array.isArray(v)) out.push(...v); else if (v) out.push(v);
        } catch { /* skip */ }
      });
      return out.find((x) => x?.['@type'] === 'Product' || (Array.isArray(x?.['@type']) && x['@type'].includes('Product'))) || null;
    }).catch(() => null);

    const ogTitle = await firstAttr(page, ['meta[property="og:title"]'], 'content');
    const ogImage = await firstAttr(page, ['meta[property="og:image"]'], 'content');
    const ogDesc = await firstAttr(page, ['meta[property="og:description"]', 'meta[name="description"]'], 'content');

    const title = ld?.name || ogTitle || (await firstText(page, ['h1', 'h1.product-title']));
    const description = ld?.description || ogDesc || (await firstText(page, ['#description', '.product-description', '[itemprop="description"]']));
    const brand = (typeof ld?.brand === 'object' ? ld.brand?.name : ld?.brand) || (await firstText(page, ['[itemprop="brand"]', '.brand', '.product-brand']));

    const offer = Array.isArray(ld?.offers) ? ld.offers[0] : ld?.offers;
    const priceRaw = offer?.price ?? offer?.lowPrice ?? null;
    const current = parsePrice(priceRaw != null ? String(priceRaw) : (await firstText(page, ['[itemprop="price"]', '.price', '.product-price'])));

    const features = await allTexts(page, '.features li, ul.product-features li, ul.features li');

    let images: { url: string; alt: string | null }[] = [];
    if (Array.isArray(ld?.image)) images = ld.image.map((u: string) => ({ url: u, alt: null }));
    else if (typeof ld?.image === 'string') images = [{ url: ld.image, alt: null }];
    else if (ogImage) images = [{ url: ogImage, alt: null }];

    return {
      platform: 'generic',
      productId: ld?.sku || ld?.productID || null,
      url,
      title: title || null,
      brand: brand || null,
      price: {
        current: current.value,
        original: null,
        currency: offer?.priceCurrency || current.currency || null,
        raw: current.raw,
      },
      rating: {
        value: ld?.aggregateRating?.ratingValue != null ? Number(ld.aggregateRating.ratingValue) : parseFloatSafe(await firstText(page, ['.rating', '[itemprop="ratingValue"]'])),
        count: ld?.aggregateRating?.reviewCount != null ? Number(ld.aggregateRating.reviewCount) : parseInteger(await firstText(page, ['[itemprop="reviewCount"]', '.review-count'])),
        scale: 5,
      },
      description: description || null,
      features,
      specifications: {},
      images,
      availability: offer?.availability || null,
      inStock: offer?.availability ? /InStock/i.test(String(offer.availability)) : null,
      seller: (typeof offer?.seller === 'object' ? offer.seller?.name : null) || null,
      variants: [],
      breadcrumbs: [],
      scrapedAt: new Date().toISOString(),
    };
  },
};

export default adapter;
