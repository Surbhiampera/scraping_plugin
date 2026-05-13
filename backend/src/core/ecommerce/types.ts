/**
 * Canonical product schema returned by every e-commerce adapter.
 * Adapters MUST conform to this shape; missing fields should be `null`
 * (never `undefined`) so the dataset is consistent across platforms.
 */
export interface ProductPrice {
  current: number | null;
  original: number | null;
  currency: string | null;
  raw?: string | null;
}

export interface ProductRating {
  value: number | null;     // e.g. 4.6
  count: number | null;     // e.g. 12,345 reviews
  scale?: number;           // typically 5
}

export interface ProductVariant {
  type: string;             // 'size' | 'color' | ...
  value: string;
  url?: string | null;
  selected?: boolean;
}

export interface ProductImage {
  url: string;
  alt?: string | null;
}

export interface ProductBreadcrumb {
  name: string;
  url?: string | null;
}

export interface Product {
  /** Source platform name, e.g. 'amazon' | 'walmart' */
  platform: string;
  /** Stable, platform-specific id (ASIN, item id, ...). Used for dedup. */
  productId: string | null;
  /** Canonical product URL */
  url: string;
  title: string | null;
  brand: string | null;
  price: ProductPrice;
  rating: ProductRating;
  description: string | null;
  features: string[];
  specifications: Record<string, string>;
  images: ProductImage[];
  availability: string | null;
  inStock: boolean | null;
  seller: string | null;
  variants: ProductVariant[];
  breadcrumbs: ProductBreadcrumb[];
  scrapedAt: string;        // ISO timestamp
  /** Free-form extras the adapter wants to surface */
  extras?: Record<string, unknown>;
}

export interface ListingPage {
  url: string;
  pageNumber: number;
  productUrls: string[];
  nextUrl: string | null;
}

export interface CrawlOptions {
  startUrl: string;
  maxPages?: number;        // pagination cap (default 20)
  maxProducts?: number;     // hard cap on products (default 500)
  concurrency?: number;     // parallel product fetches (default 4)
  productDelayMs?: number;  // delay between product fetches (default 600)
  pageDelayMs?: number;     // delay between listing pages (default 1500)
  productRetries?: number;  // per-product retry count (default 2)
  headless?: boolean;
  proxy?: string | null;
  /** Restrict to a specific platform name; otherwise auto-detected. */
  platform?: string;
}

export interface CrawlResult {
  platform: string;
  startUrl: string;
  pagesCrawled: number;
  productsDiscovered: number;
  productsScraped: number;
  productsFailed: number;
  durationMs: number;
  products: Product[];
  failures: Array<{ url: string; reason: string }>;
}
