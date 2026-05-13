import type { Page } from 'playwright';
import { ScraperEngine, stealthRetryNavigation } from '../scraper';
import type { EcommerceAdapter } from './adapter';
import { resolveAdapter, getAdapterByName } from './registry';
import { TaskPool, jitter } from './concurrency';
import type { CrawlOptions, CrawlResult, Product } from './types';

/* ----------------------- listing pagination loop ----------------------- */

async function crawlListings(
  engine: ScraperEngine,
  adapter: EcommerceAdapter,
  startUrl: string,
  maxPages: number,
  pageDelayMs: number,
  productCap: number,
  log: (msg: string) => void,
): Promise<{ urls: string[]; pagesCrawled: number }> {
  const seen = new Set<string>();   // dedup by canonical product URL
  const seenIds = new Set<string>(); // dedup by platform productId
  const collected: string[] = [];

  let currentUrl: string | null = startUrl;
  let pageNum = 0;

  while (currentUrl && pageNum < maxPages && collected.length < productCap) {
    pageNum++;
    log(`[listing ${pageNum}] ${currentUrl}`);

    let page: Page | null = null;
    try {
      const nav = await stealthRetryNavigation(engine, currentUrl, { maxRetries: 2 });
      page = nav.page;
      if (nav.block.blocked) {
        log(`  blocked (${nav.block.provider}: ${nav.block.reason}); aborting pagination`);
        break;
      }

      await adapter.prepareListing(page);
      const listing = await adapter.extractListing(page, currentUrl, pageNum);

      let added = 0;
      for (const u of listing.productUrls) {
        const id = adapter.productIdFromUrl?.(u) || null;
        if (id && seenIds.has(id)) continue;
        if (seen.has(u)) continue;
        seen.add(u);
        if (id) seenIds.add(id);
        collected.push(u);
        added++;
        if (collected.length >= productCap) break;
      }
      log(`  found ${listing.productUrls.length} links, +${added} new (total ${collected.length})`);

      currentUrl = listing.nextUrl;
    } catch (err: any) {
      log(`  listing error: ${err?.message || err}`);
      currentUrl = null;
    } finally {
      // close just the per-page context to release memory
      await page?.context().close().catch(() => {});
    }

    if (currentUrl) await new Promise((r) => setTimeout(r, jitter(pageDelayMs)));
  }

  return { urls: collected, pagesCrawled: pageNum };
}

/* -------------------------- product extraction ------------------------- */

async function scrapeProduct(
  engine: ScraperEngine,
  adapter: EcommerceAdapter,
  url: string,
  retries: number,
): Promise<Product> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let page: Page | null = null;
    try {
      const nav = await stealthRetryNavigation(engine, url, { maxRetries: 1 });
      page = nav.page;
      if (nav.block.blocked) {
        throw new Error(`blocked (${nav.block.provider}): ${nav.block.reason}`);
      }
      const product = await adapter.extractProduct(page, url);
      return product;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1) + Math.random() * 800));
      }
    } finally {
      await page?.context().close().catch(() => {});
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/* ------------------------------- public ------------------------------- */

/**
 * Crawl an e-commerce listing URL end-to-end and return a clean,
 * deduplicated product dataset.
 */
export async function crawlEcommerce(
  opts: CrawlOptions,
  onLog?: (msg: string) => void,
): Promise<CrawlResult> {
  const log = (msg: string) => onLog?.(msg);

  const adapter =
    (opts.platform && getAdapterByName(opts.platform)) || resolveAdapter(opts.startUrl);
  log(`[ecommerce] adapter=${adapter.name} url=${opts.startUrl}`);

  const maxPages = opts.maxPages ?? 20;
  const maxProducts = opts.maxProducts ?? 500;
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const productDelayMs = opts.productDelayMs ?? 600;
  const pageDelayMs = opts.pageDelayMs ?? 1500;
  const productRetries = opts.productRetries ?? 2;

  const t0 = Date.now();
  const engine = new ScraperEngine();
  await engine.init({ headless: opts.headless, proxy: opts.proxy });

  const products: Product[] = [];
  const failures: { url: string; reason: string }[] = [];
  let pagesCrawled = 0;
  let productUrls: string[] = [];

  try {
    const listing = await crawlListings(engine, adapter, opts.startUrl, maxPages, pageDelayMs, maxProducts, log);
    pagesCrawled = listing.pagesCrawled;
    productUrls = listing.urls;
    log(`[ecommerce] collected ${productUrls.length} unique product URLs across ${pagesCrawled} listing pages`);

    const pool = new TaskPool({ concurrency, minIntervalMs: productDelayMs });
    const tasks = productUrls.map((url) =>
      pool.run(async () => {
        try {
          const product = await scrapeProduct(engine, adapter, url, productRetries);
          products.push(product);
          log(`  ✓ ${product.title?.slice(0, 80) || url}`);
        } catch (err: any) {
          const reason = err?.message || String(err);
          failures.push({ url, reason });
          log(`  ✗ ${url} -> ${reason}`);
        }
      }),
    );
    await Promise.all(tasks);
  } finally {
    await engine.close().catch(() => {});
  }

  // Final dedup pass on productId / url just in case adapters disagreed.
  const seenKey = new Set<string>();
  const deduped = products.filter((p) => {
    const key = (p.productId && `${p.platform}:${p.productId}`) || p.url;
    if (seenKey.has(key)) return false;
    seenKey.add(key);
    return true;
  });

  return {
    platform: adapter.name,
    startUrl: opts.startUrl,
    pagesCrawled,
    productsDiscovered: productUrls.length,
    productsScraped: deduped.length,
    productsFailed: failures.length,
    durationMs: Date.now() - t0,
    products: deduped,
    failures,
  };
}
