import { Page, ElementHandle } from 'playwright';
import { resolveUrl } from './robustExtract';

export type Variant = {
  label: string;
  type: 'size' | 'color' | 'style' | 'other';
  options: string[];
};

export type RatingSummary = {
  value: number;
  bestRating: number;
  ratingCount: number;
  reviewCount: number;
};

export type ReviewExcerpt = {
  author: string;
  rating: number;
  text: string;
  date: string;
};

export type ProductSignals = {
  variants: Variant[];
  rating: RatingSummary | null;
  reviews: ReviewExcerpt[];
  availability: string;
  category: string;
  specs: Record<string, string>;
};

// ─── VARIANTS ───

export async function extractVariants(el: ElementHandle, page: Page): Promise<Variant[]> {
  const variants: Variant[] = [];

  // Method 1: <select> elements for size/color/style
  const selectVariants = await el.$$eval(
    'select[name*="size" i], select[name*="color" i], select[name*="variant" i], select[name*="option" i], select[id*="size" i], select[id*="color" i]',
    (selects: any[]) =>
      selects.map((sel) => {
        const name = (sel.getAttribute('name') || sel.getAttribute('id') || '').toLowerCase();
        const options = Array.from(sel.querySelectorAll('option'))
          .map((opt: any) => (opt.textContent || '').trim())
          .filter((t: string) => t && t !== 'Select' && t !== 'Choose' && t.length > 0);
        let type: 'size' | 'color' | 'style' | 'other' = 'other';
        if (/size/i.test(name)) type = 'size';
        else if (/color|colour/i.test(name)) type = 'color';
        else if (/style|type/i.test(name)) type = 'style';
        return { label: name, type, options };
      }),
  ).catch(() => []);
  variants.push(...selectVariants.filter((v) => v.options.length > 0));

  // Method 2: Swatch buttons (color/size buttons)
  const swatchVariants = await el.evaluate(() => {
    const groups: { label: string; type: 'size' | 'color' | 'other'; options: string[] }[] = [];

    // Color swatches
    const colorEls = document.querySelectorAll(
      '[class*="swatch"] [class*="color"], [class*="color-option"], [data-option-type="color"] button, [data-option-type="color"] a',
    );
    if (colorEls.length > 1) {
      const options = Array.from(colorEls)
        .map((el: any) => el.getAttribute('title') || el.getAttribute('aria-label') || (el.textContent || '').trim())
        .filter(Boolean);
      if (options.length > 1) groups.push({ label: 'color', type: 'color', options });
    }

    // Size buttons
    const sizeEls = document.querySelectorAll(
      '[class*="swatch"] [class*="size"], [class*="size-option"], [data-option-type="size"] button, [data-option-type="size"] a',
    );
    if (sizeEls.length > 1) {
      const options = Array.from(sizeEls)
        .map((el: any) => el.getAttribute('title') || el.getAttribute('aria-label') || (el.textContent || '').trim())
        .filter(Boolean);
      if (options.length > 1) groups.push({ label: 'size', type: 'size', options });
    }

    return groups;
  }).catch(() => []);
  variants.push(...swatchVariants);

  return variants;
}

// ─── RATINGS ───

export async function extractRating(el: ElementHandle, page: Page): Promise<RatingSummary | null> {
  // Method 1: itemprop (highest priority)
  const itempropRating = await el.evaluate((root: any) => {
    const ratingEl = root.querySelector('[itemprop="ratingValue"]');
    const countEl = root.querySelector('[itemprop="ratingCount"], [itemprop="reviewCount"]');
    const bestEl = root.querySelector('[itemprop="bestRating"]');
    if (!ratingEl) return null;
    const value = parseFloat(ratingEl.getAttribute('content') || ratingEl.textContent || '');
    const count = parseInt(countEl?.getAttribute('content') || countEl?.textContent || '0', 10);
    const best = parseFloat(bestEl?.getAttribute('content') || bestEl?.textContent || '5');
    return isNaN(value) ? null : { value, bestRating: best || 5, ratingCount: count, reviewCount: count };
  }).catch(() => null);
  if (itempropRating) return itempropRating;

  // Method 2: data-rating attribute
  const dataRating = await el.$eval('[data-rating]', (el: any) => {
    const value = parseFloat(el.getAttribute('data-rating') || '');
    return isNaN(value) ? null : { value, bestRating: 5, ratingCount: 0, reviewCount: 0 };
  }).catch(() => null);
  if (dataRating) return dataRating;

  // Method 3: Star classes (e.g. "rating-4", "stars-4-5")
  const starClass = await el.$eval('[class*="rating"], [class*="stars"]', (el: any) => {
    const cls = el.getAttribute('class') || '';
    const match = cls.match(/(?:rating|stars?)[_-]?(\d)(?:[_-](\d))?/i);
    if (!match) return null;
    const whole = parseInt(match[1], 10);
    const frac = match[2] ? parseInt(match[2], 10) / 10 : 0;
    return { value: whole + frac, bestRating: 5, ratingCount: 0, reviewCount: 0 };
  }).catch(() => null);
  if (starClass) return starClass;

  // Method 4: aria-label with rating
  const ariaRating = await el.$eval('[aria-label*="rating" i], [aria-label*="stars" i], [aria-label*="out of" i]', (el: any) => {
    const label = el.getAttribute('aria-label') || '';
    const match = label.match(/(\d+(?:\.\d+)?)\s*(?:out of|\/)\s*(\d+)/i);
    if (!match) return null;
    return { value: parseFloat(match[1]), bestRating: parseFloat(match[2]) || 5, ratingCount: 0, reviewCount: 0 };
  }).catch(() => null);
  if (ariaRating) return ariaRating;

  return null;
}

// ─── REVIEWS ───

export async function extractReviews(el: ElementHandle, page: Page, maxReviews = 5): Promise<ReviewExcerpt[]> {
  // Method 1: itemprop reviews
  const itempropReviews = await el.$$eval('[itemprop="review"], [itemtype*="Review"]', (els: any[]) =>
    els.slice(0, 10).map((el) => {
      const author = el.querySelector('[itemprop="author"]')?.textContent?.trim() || '';
      const ratingEl = el.querySelector('[itemprop="ratingValue"]');
      const rating = ratingEl ? parseFloat(ratingEl.getAttribute('content') || ratingEl.textContent || '0') : 0;
      const text = el.querySelector('[itemprop="reviewBody"], [itemprop="description"]')?.textContent?.trim() || '';
      const date = el.querySelector('[itemprop="datePublished"]')?.getAttribute('content') || el.querySelector('[itemprop="datePublished"]')?.textContent?.trim() || '';
      return { author, rating: isNaN(rating) ? 0 : rating, text: text.slice(0, 500), date };
    }),
  ).catch(() => []);
  if (itempropReviews.length > 0) return itempropReviews.slice(0, maxReviews);

  // Method 2: Common review class patterns
  const classReviews = await el.$$eval(
    '[class*="review-item"], [class*="review-card"], [class*="customer-review"], .review',
    (els: any[]) =>
      els.slice(0, 10).map((el) => {
        const author = (el.querySelector('[class*="author"], [class*="name"], [class*="reviewer"]')?.textContent || '').trim();
        const text = (el.querySelector('[class*="body"], [class*="content"], [class*="text"], p')?.textContent || '').trim();
        const ratingEl = el.querySelector('[class*="rating"], [class*="stars"]');
        let rating = 0;
        if (ratingEl) {
          const ariaLabel = ratingEl.getAttribute('aria-label') || '';
          const match = ariaLabel.match(/(\d+(?:\.\d+)?)/);
          if (match) rating = parseFloat(match[1]);
        }
        const dateEl = el.querySelector('time, [class*="date"]');
        const date = dateEl?.getAttribute('datetime') || (dateEl?.textContent || '').trim();
        return { author, rating, text: text.slice(0, 500), date };
      }),
  ).catch(() => []);
  if (classReviews.length > 0) return classReviews.filter((r) => r.text.length > 10).slice(0, maxReviews);

  return [];
}

// ─── AVAILABILITY ───

export async function extractAvailability(el: ElementHandle): Promise<string> {
  // itemprop
  const itemprop = await el.$eval('[itemprop="availability"]', (el: any) => {
    const content = el.getAttribute('content') || el.getAttribute('href') || (el.textContent || '').trim();
    return content.split('/').pop() || content;
  }).catch(() => '');
  if (itemprop) return itemprop;

  // Class-based
  const classBased = await el.$eval(
    '[class*="availability"], [class*="stock"], [class*="in-stock"], [class*="out-of-stock"]',
    (el: any) => (el.textContent || '').trim(),
  ).catch(() => '');
  if (classBased) return classBased.slice(0, 100);

  return '';
}

// ─── SPECS / DETAILS TABLE ───

export async function extractSpecs(el: ElementHandle): Promise<Record<string, string>> {
  // Method 1: table rows (key-value pairs)
  const tableSpecs = await el.$$eval(
    'table tr, [class*="spec"] tr, [class*="detail"] tr, [class*="attribute"] tr',
    (rows: any[]) => {
      const specs: Record<string, string> = {};
      for (const row of rows.slice(0, 30)) {
        const cells = Array.from(row.querySelectorAll('td, th'));
        if (cells.length === 2) {
          const key = ((cells[0] as any).textContent || '').trim();
          const val = ((cells[1] as any).textContent || '').trim();
          if (key && val && key.length < 60 && val.length < 200) {
            specs[key] = val;
          }
        }
      }
      return specs;
    },
  ).catch(() => ({}));
  if (Object.keys(tableSpecs).length > 0) return tableSpecs;

  // Method 2: dl/dt/dd pairs
  const dlSpecs = await el.$$eval('dl dt, dl dd', (els: any[]) => {
    const specs: Record<string, string> = {};
    for (let i = 0; i < els.length - 1; i += 2) {
      const key = (els[i]?.textContent || '').trim();
      const val = (els[i + 1]?.textContent || '').trim();
      if (key && val) specs[key] = val;
    }
    return specs;
  }).catch(() => ({}));
  if (Object.keys(dlSpecs).length > 0) return dlSpecs;

  return {};
}

// ─── CATEGORY ───

export async function extractCategory(el: ElementHandle, page: Page): Promise<string> {
  // Breadcrumbs (pick second-to-last as category)
  const breadcrumb = await page.$$eval(
    'nav[aria-label*="breadcrumb" i] li, .breadcrumb li, [class*="breadcrumb"] li',
    (lis: any[]) => {
      if (lis.length < 2) return '';
      return (lis[lis.length - 2]?.textContent || '').trim();
    },
  ).catch(() => '');
  if (breadcrumb) return breadcrumb;

  // itemprop category
  const itemprop = await el.$eval('[itemprop="category"]', (el: any) => (el.textContent || '').trim()).catch(() => '');
  if (itemprop) return itemprop;

  return '';
}

// ─── JSON-LD ENRICHMENT ───

export function extractSignalsFromJsonLd(jsonLd: any[]): Partial<ProductSignals> {
  const signals: Partial<ProductSignals> = {};

  for (const item of jsonLd) {
    if (!item || typeof item !== 'object') continue;
    const type = (item['@type'] || '').toString().toLowerCase();

    if (type === 'product' || type === 'offer') {
      // Variants from offers array
      if (Array.isArray(item.offers) && item.offers.length > 1) {
        const variantOptions: string[] = [];
        for (const offer of item.offers) {
          const name = offer.name || offer.sku || '';
          if (name) variantOptions.push(name);
        }
        if (variantOptions.length > 1) {
          signals.variants = [{ label: 'variant', type: 'other', options: variantOptions }];
        }
      }

      // Availability
      if (item.offers?.availability) {
        const avail = item.offers.availability.toString().split('/').pop() || '';
        if (avail) signals.availability = avail;
      } else if (Array.isArray(item.offers) && item.offers[0]?.availability) {
        signals.availability = item.offers[0].availability.toString().split('/').pop() || '';
      }

      // Rating
      const agg = item.aggregateRating;
      if (agg) {
        signals.rating = {
          value: parseFloat(agg.ratingValue) || 0,
          bestRating: parseFloat(agg.bestRating) || 5,
          ratingCount: parseInt(agg.ratingCount || '0', 10),
          reviewCount: parseInt(agg.reviewCount || '0', 10),
        };
      }

      // Reviews
      if (Array.isArray(item.review)) {
        signals.reviews = item.review.slice(0, 5).map((r: any) => ({
          author: typeof r.author === 'string' ? r.author : r.author?.name || '',
          rating: parseFloat(r.reviewRating?.ratingValue || '0'),
          text: (r.reviewBody || r.description || '').slice(0, 500),
          date: r.datePublished || '',
        }));
      }

      // Category
      if (item.category) {
        signals.category = typeof item.category === 'string' ? item.category : '';
      }
    }
  }

  return signals;
}

// ─── MASTER: Enrich a product entity ───

export async function enrichProductSignals(
  el: ElementHandle,
  page: Page,
  jsonLd: any[],
): Promise<ProductSignals> {
  // Start with JSON-LD (highest quality)
  const ldSignals = extractSignalsFromJsonLd(jsonLd);

  // Fill gaps from DOM
  const [variants, rating, reviews, availability, category, specs] = await Promise.all([
    ldSignals.variants?.length ? Promise.resolve(ldSignals.variants) : extractVariants(el, page),
    ldSignals.rating ? Promise.resolve(ldSignals.rating) : extractRating(el, page),
    ldSignals.reviews?.length ? Promise.resolve(ldSignals.reviews) : extractReviews(el, page),
    ldSignals.availability ? Promise.resolve(ldSignals.availability) : extractAvailability(el),
    ldSignals.category ? Promise.resolve(ldSignals.category) : extractCategory(el, page),
    extractSpecs(el),
  ]);

  return {
    variants,
    rating,
    reviews,
    availability,
    category,
    specs,
  };
}

// ─── Lightweight listing-level extraction (for cards) ───

export async function extractListingSignals(el: ElementHandle): Promise<{
  rating: RatingSummary | null;
  reviewCount: number;
  availability: string;
}> {
  const [rating, availability] = await Promise.all([
    extractRating(el, null as any),
    extractAvailability(el),
  ]);

  // Quick review count from text like "123 reviews"
  const reviewCountText = await el.$eval(
    '[class*="review-count"], [class*="reviews"], [class*="ratings"]',
    (el: any) => (el.textContent || '').trim(),
  ).catch(() => '');
  let reviewCount = rating?.reviewCount || 0;
  if (!reviewCount && reviewCountText) {
    const match = reviewCountText.match(/(\d[\d,]*)\s*(?:review|rating)/i);
    if (match) reviewCount = parseInt(match[1].replace(/,/g, ''), 10);
  }

  return { rating, reviewCount, availability };
}
