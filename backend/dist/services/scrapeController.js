"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScrapeController = void 0;
const node_url_1 = require("node:url");
const scraper_1 = require("../core/scraper");
const plugin_1 = require("../core/plugin");
const common_1 = require("../models/common");
const crawler_1 = require("../core/crawler");
const smartScrape_1 = require("../core/smartScrape");
const robustExtract_1 = require("../core/robustExtract");
exports.ScrapeController = {
    async scrapeUrl(req, res) {
        const { url, selectors } = req.body;
        if (!url)
            return res.status(400).json({ error: 'url required' });
        const engine = new scraper_1.ScraperEngine();
        await engine.init();
        let data;
        let domain;
        let block;
        try {
            // Use stealth retry to handle access-denied pages
            const nav = await (0, scraper_1.stealthRetryNavigation)(engine, url);
            const page = nav.page;
            block = nav.block;
            await (0, robustExtract_1.waitForDynamicContent)(page, { scrolls: 2 }).catch(() => { });
            domain = new node_url_1.URL(url).hostname.replace(/^www\./, '');
            const plugin = await (0, plugin_1.loadPluginByDomain)(domain);
            if (plugin) {
                data = (0, robustExtract_1.deepSanitizeNulls)(await plugin.run({ url, page }));
            }
            else {
                data = await (0, crawler_1.extractPageFlexible)(page, url, selectors);
            }
        }
        finally {
            await engine.close();
        }
        const saved = await common_1.ScrapedData.create({
            website: domain,
            url,
            data,
            scrapeDate: new Date(),
        });
        return res.json({ ok: true, dataId: saved._id, data, blocked: block.blocked ? block : undefined });
    },
    async runJob(req, res) {
        const { plugin: pluginDomain, url } = req.body;
        if (!pluginDomain && !url)
            return res.status(400).json({ error: 'plugin or url required' });
        const engine = new scraper_1.ScraperEngine();
        await engine.init();
        let records = [];
        let domain = '';
        try {
            const page = await engine.newPage();
            if (pluginDomain) {
                const plugin = await (0, plugin_1.loadPluginByDomain)(pluginDomain);
                if (!plugin) {
                    return res.status(404).json({ error: 'plugin not found' });
                }
                domain = plugin.domain;
                records = await plugin.run({ url: `https://${plugin.domain}`, page });
            }
            else if (url) {
                await (0, robustExtract_1.withRetry)(() => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).then(() => { }), { retries: 2, label: `runJob:goto ${url}` });
                await page.waitForLoadState('networkidle').catch(() => { });
                await (0, robustExtract_1.waitForDynamicContent)(page, { scrolls: 2 }).catch(() => { });
                domain = new node_url_1.URL(url).hostname.replace(/^www\./, '');
                const cfg = await common_1.ScrapingConfig.findOne({ website: domain }).sort({ version: -1 });
                if (cfg) {
                    records = await (0, scraper_1.extractBySelectors)(page, cfg.selectors);
                }
            }
        }
        finally {
            await engine.close();
        }
        const sanitized = (0, robustExtract_1.deepSanitizeNulls)(records);
        const saved = await common_1.ScrapedData.create({ website: domain, url: url || '', data: sanitized, scrapeDate: new Date() });
        return res.json({ ok: true, count: records.length, dataId: saved._id, data: sanitized });
    },
    async crawlSite(req, res) {
        const { url, selectors, maxPages, maxDepth, sameOriginOnly, includePathRegex, excludePathRegex, delayMs } = req.body;
        if (!url)
            return res.status(400).json({ error: 'url required' });
        const result = await (0, crawler_1.crawlSite)({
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
    async crawlStartBackground(req, res) {
        const { url, selectors, maxPages, maxDepth, sameOriginOnly, includePathRegex, excludePathRegex, delayMs, maxScrolls } = req.body;
        if (!url)
            return res.status(400).json({ error: 'url required' });
        const r = await (0, crawler_1.startCrawlBackground)({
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
    async crawlStatus(_req, res) {
        return res.json((0, crawler_1.getCrawlStatus)());
    },
    async crawlStop(_req, res) {
        (0, crawler_1.requestCrawlStop)();
        return res.json({ ok: true });
    },
    async smartStart(req, res) {
        const { url } = req.body;
        if (!url)
            return res.status(400).json({ error: 'url required' });
        const preview = await (0, smartScrape_1.smartScrapeStart)(url);
        return res.json({ ok: true, ...preview });
    },
};
