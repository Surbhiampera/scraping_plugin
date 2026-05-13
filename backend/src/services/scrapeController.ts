import type { Request, Response } from 'express';
import { URL } from 'node:url';
import { ScraperEngine, extractBySelectors, stealthRetryNavigation } from '../core/scraper';
import { loadPluginByDomain } from '../core/plugin';
import { ScrapedData, ScrapingConfig } from '../models/common';
import { crawlSite, getCrawlStatus, requestCrawlStop, startCrawlBackground, extractPageFlexible } from '../core/crawler';
import { smartScrapeStart } from '../core/smartScrape';
import { withRetry, waitForDynamicContent, deepSanitizeNulls } from '../core/robustExtract';
import { crawlEcommerce } from '../core/ecommerce/crawler';
import { listAdapters, resolveAdapter } from '../core/ecommerce/registry';

export const ScrapeController = {
  async scrapeUrl(req: Request, res: Response) {
    const { url, selectors } = req.body as { url: string; selectors?: Record<string, string> };
    if (!url) return res.status(400).json({ error: 'url required' });

    const engine = new ScraperEngine();
    await engine.init();

    let data: any;
    let domain: string;
    let block: any;
    try {
      // Use stealth retry to handle access-denied pages
      const nav = await stealthRetryNavigation(engine, url);
      const page = nav.page;
      block = nav.block;
      await waitForDynamicContent(page, { scrolls: 2 }).catch(() => {});

      domain = new URL(url).hostname.replace(/^www\./, '');
      const plugin = await loadPluginByDomain(domain);

      if (plugin) {
        data = deepSanitizeNulls(await plugin.run({ url, page }));
      } else {
        data = await extractPageFlexible(page, url, selectors);
      }
    } finally {
      await engine.close();
    }

    const saved = await ScrapedData.create({
      website: domain,
      url,
      data,
      scrapeDate: new Date(),
    });

    return res.json({ ok: true, dataId: saved._id, data, blocked: block.blocked ? block : undefined });
  },

  async runJob(req: Request, res: Response) {
    const { plugin: pluginDomain, url } = req.body as { plugin?: string; url?: string };
    if (!pluginDomain && !url) return res.status(400).json({ error: 'plugin or url required' });

    const engine = new ScraperEngine();
    await engine.init();

    let records: any[] = [];
    let domain = '';
    try {
      const page = await engine.newPage();

      if (pluginDomain) {
        const plugin = await loadPluginByDomain(pluginDomain);
        if (!plugin) {
          return res.status(404).json({ error: 'plugin not found' });
        }
        domain = plugin.domain;
        records = await plugin.run({ url: `https://${plugin.domain}`, page });
      } else if (url) {
        await withRetry(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).then(() => {}), { retries: 2, label: `runJob:goto ${url}` });
        await page.waitForLoadState('networkidle').catch(() => {});
        await waitForDynamicContent(page, { scrolls: 2 }).catch(() => {});
        domain = new URL(url).hostname.replace(/^www\./, '');
        const cfg = await ScrapingConfig.findOne({ website: domain }).sort({ version: -1 });
        if (cfg) {
          records = await extractBySelectors(page, cfg.selectors);
        }
      }
    } finally {
      await engine.close();
    }

    const sanitized = deepSanitizeNulls(records);
    const saved = await ScrapedData.create({ website: domain, url: url || '', data: sanitized, scrapeDate: new Date() });
    return res.json({ ok: true, count: records.length, dataId: saved._id, data: sanitized });
  },

  async crawlSite(req: Request, res: Response) {
    const { url, selectors, maxPages, maxDepth, sameOriginOnly, includePathRegex, excludePathRegex, delayMs } = req.body as any;
    if (!url) return res.status(400).json({ error: 'url required' });
    const result = await crawlSite({
      startUrl: url,
      selectors,
      maxPages: typeof maxPages === 'number' ? maxPages : undefined,
      maxDepth: typeof maxDepth === 'number' ? maxDepth : undefined,
      sameOriginOnly: sameOriginOnly !== undefined ? !!sameOriginOnly : undefined,
      includePathRegex,
      excludePathRegex,
      delayMs: typeof delayMs === 'number' ? delayMs : undefined,
    });
    return res.json({ ...result, ok: true });
  },

  async crawlStartBackground(req: Request, res: Response) {
    const { url, selectors, maxPages, maxDepth, sameOriginOnly, includePathRegex, excludePathRegex, delayMs, maxScrolls } = req.body as any;
    if (!url) return res.status(400).json({ error: 'url required' });
    const r = await startCrawlBackground({
      startUrl: url,
      selectors,
      maxPages: typeof maxPages === 'number' ? maxPages : undefined,
      maxDepth: typeof maxDepth === 'number' ? maxDepth : undefined,
      sameOriginOnly: sameOriginOnly !== undefined ? !!sameOriginOnly : undefined,
      includePathRegex,
      excludePathRegex,
      delayMs: typeof delayMs === 'number' ? delayMs : undefined,
      maxScrolls: typeof maxScrolls === 'number' ? maxScrolls : undefined,
    });
    return res.json(r);
  },

  async crawlStatus(_req: Request, res: Response) {
    return res.json(getCrawlStatus());
  },

  async crawlStop(_req: Request, res: Response) {
    requestCrawlStop();
    return res.json({ ok: true });
  },

  async smartStart(req: Request, res: Response) {
    const { url } = req.body as { url: string };
    if (!url) return res.status(400).json({ error: 'url required' });
    const preview = await smartScrapeStart(url);
    return res.json({ ok: true, ...preview });
  },

  /**
   * End-to-end e-commerce crawl: pagination → product link extraction →
   * deep product detail scraping. Returns a normalized, deduplicated dataset
   * and persists it to ScrapedData.
   *
   * POST /api/scrape/ecommerce
   * Body: {
   *   url: string,
   *   maxPages?, maxProducts?, concurrency?, productDelayMs?,
   *   pageDelayMs?, productRetries?, platform?
   * }
   */
  async ecommerce(req: Request, res: Response) {
    const body = req.body as {
      url: string;
      maxPages?: number;
      maxProducts?: number;
      concurrency?: number;
      productDelayMs?: number;
      pageDelayMs?: number;
      productRetries?: number;
      platform?: string;
    };
    if (!body?.url) return res.status(400).json({ error: 'url required' });

    const logs: string[] = [];
    const result = await crawlEcommerce(
      {
        startUrl: body.url,
        maxPages: body.maxPages,
        maxProducts: body.maxProducts,
        concurrency: body.concurrency,
        productDelayMs: body.productDelayMs,
        pageDelayMs: body.pageDelayMs,
        productRetries: body.productRetries,
        platform: body.platform,
      },
      (msg) => logs.push(msg),
    );

    let domain = '';
    try { domain = new URL(body.url).hostname.replace(/^www\./, ''); } catch { /* noop */ }

    const saved = await ScrapedData.create({
      website: domain,
      url: body.url,
      data: deepSanitizeNulls({ ...result, logs }),
      scrapeDate: new Date(),
    });

    return res.json({
      ok: true,
      dataId: saved._id,
      platform: result.platform,
      pagesCrawled: result.pagesCrawled,
      productsDiscovered: result.productsDiscovered,
      productsScraped: result.productsScraped,
      productsFailed: result.productsFailed,
      durationMs: result.durationMs,
      products: result.products,
      failures: result.failures,
    });
  },

  /** GET /api/ecommerce/adapters – list available e-commerce adapters. */
  async ecommerceAdapters(req: Request, res: Response) {
    const url = (req.query.url as string) || '';
    return res.json({
      ok: true,
      adapters: listAdapters().map((a) => ({ name: a.name, hostnames: a.hostnames })),
      resolved: url ? resolveAdapter(url).name : null,
    });
  },
};
