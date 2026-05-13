import type { Page } from 'playwright';
import type { ListingPage, Product } from './types';

/**
 * Every e-commerce platform is implemented as an Adapter.
 * Adding a new site (Target, eBay, BestBuy, ...) is a matter of dropping
 * a new file under `./adapters/` and registering it in `registry.ts`.
 */
export interface EcommerceAdapter {
  /** Lowercase platform identifier (used for routing + storage). */
  name: string;

  /** Hostnames this adapter handles (without leading `www.`). */
  hostnames: string[];

  /**
   * Decide if a URL belongs to this adapter. Default impl in registry uses
   * `hostnames`, but adapters can override (e.g. for sub-paths only).
   */
  matches?: (url: string) => boolean;

  /**
   * Detect that a listing page has finished loading (handles infinite scroll
   * / lazy-loaded grids when needed).
   */
  prepareListing: (page: Page) => Promise<void>;

  /**
   * Extract ALL product detail URLs from the current listing page and the
   * URL of the next pagination page (or null when last page reached).
   */
  extractListing: (page: Page, currentUrl: string, pageNumber: number) => Promise<ListingPage>;

  /**
   * Scrape a single product detail page into the canonical schema.
   */
  extractProduct: (page: Page, url: string) => Promise<Product>;

  /** Optional product id derivation from URL (used for dedup before fetch). */
  productIdFromUrl?: (url: string) => string | null;
}

/* --------------------------- shared helpers --------------------------- */

export function parsePrice(raw: string | null | undefined): { value: number | null; currency: string | null; raw: string | null } {
  if (!raw) return { value: null, currency: null, raw: null };
  const trimmed = String(raw).replace(/\s+/g, ' ').trim();
  const currency =
    /US?\$|USD/i.test(trimmed) ? 'USD' :
    /£|GBP/i.test(trimmed) ? 'GBP' :
    /€|EUR/i.test(trimmed) ? 'EUR' :
    /₹|INR/i.test(trimmed) ? 'INR' :
    /¥|JPY|CNY/i.test(trimmed) ? 'JPY' :
    null;
  // Preserve the LAST decimal-looking number (handles "Was $19.99 Now $14.50")
  const match = trimmed.match(/(\d{1,3}(?:[,.\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/g);
  if (!match || match.length === 0) return { value: null, currency, raw: trimmed };
  const last = match[match.length - 1];
  const normalized = last.replace(/[,\s](?=\d{3}\b)/g, '').replace(',', '.');
  const value = Number(normalized);
  return { value: Number.isFinite(value) ? value : null, currency, raw: trimmed };
}

export function parseInteger(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = String(raw).replace(/,/g, '').match(/\d+/);
  return m ? Number(m[0]) : null;
}

export function parseFloatSafe(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = String(raw).match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/**
 * Try a list of selectors and return the textContent from the first match.
 * Designed for "fallback selector" strategy required when sites A/B test layout.
 */
export async function firstText(page: Page, selectors: string[]): Promise<string | null> {
  for (const sel of selectors) {
    try {
      const text = await page.$eval(sel, (el) =>
        ((el as HTMLElement).innerText || el.textContent || '').trim()
      );
      if (text) return text;
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function firstAttr(page: Page, selectors: string[], attr: string): Promise<string | null> {
  for (const sel of selectors) {
    try {
      const v = await page.$eval(sel, (el, a) => el.getAttribute(a as string), attr);
      if (v) return v;
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function allTexts(page: Page, selector: string): Promise<string[]> {
  try {
    return (await page.$$eval(selector, (els) =>
      els.map((el) => ((el as HTMLElement).innerText || el.textContent || '').trim()).filter(Boolean)
    )) as string[];
  } catch {
    return [];
  }
}

export function absUrl(href: string, base: string): string | null {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

export function uniq<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}
