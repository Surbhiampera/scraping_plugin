"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.smartScrapeStart = smartScrapeStart;
const axios_1 = __importDefault(require("axios"));
const node_url_1 = require("node:url");
const scraper_1 = require("./scraper");
const siteClassifier_1 = require("./siteClassifier");
const hierarchy_1 = require("./hierarchy");
const crawler_1 = require("./crawler");
const plugin_1 = require("./plugin");
const PLAN_BY_SITE_TYPE = {
    ecommerce: { maxPages: 100, maxDepth: 4, maxScrolls: 3, delayMs: 500 },
    content: { maxPages: 80, maxDepth: 4, maxScrolls: 0, delayMs: 300 },
    docs: { maxPages: 100, maxDepth: 5, maxScrolls: 0, delayMs: 200 },
    directory: { maxPages: 60, maxDepth: 3, maxScrolls: 2, delayMs: 500 },
    company: { maxPages: 30, maxDepth: 3, maxScrolls: 0, delayMs: 300 },
    mixed: { maxPages: 50, maxDepth: 3, maxScrolls: 1, delayMs: 300 },
};
const DEFAULT_EXCLUDE_PATH_REGEX = '(login|logout|signup|register|cart|checkout|account|wishlist|search\\?)';
function buildCrawlPlan(siteType) {
    const base = PLAN_BY_SITE_TYPE[siteType] ?? PLAN_BY_SITE_TYPE.mixed;
    return {
        ...base,
        sameOriginOnly: true,
        excludePathRegex: DEFAULT_EXCLUDE_PATH_REGEX,
    };
}
async function smartScrapeStart(url) {
    const parsed = new node_url_1.URL(url);
    const domain = parsed.hostname.replace(/^www\./, '');
    const engine = new scraper_1.ScraperEngine();
    try {
        await engine.init();
        // Navigate with stealth retry on access-denied
        const { page, block } = await (0, scraper_1.stealthRetryNavigation)(engine, url);
        // If still blocked after retries, return early with block info
        if (block.blocked) {
            const plan = buildCrawlPlan('mixed');
            await engine.close();
            return {
                domain,
                classification: {
                    siteType: 'mixed',
                    pageType: 'unknown',
                    industryType: 'unknown',
                    confidence: 0,
                    industryConfidence: 0,
                    signals: [`blocked:${block.provider}`],
                    industrySignals: [],
                },
                meta: { title: 'Access Denied', description: `Blocked by ${block.provider || 'bot protection'}: ${block.reason}`, favicon: '', og: {} },
                hierarchy: { breadcrumbs: [], headingTree: [], sections: [] },
                relationships: [],
                techStack: [],
                plan,
                hasPlugin: false,
                blocked: block,
            };
        }
        // Extract full metadata with a 20 s timeout
        let fullMetadata = null;
        try {
            fullMetadata = await Promise.race([
                (0, scraper_1.extractFullMetadata)(page),
                new Promise((_, reject) => setTimeout(() => reject(new Error('metadata extraction timeout')), 20_000)),
            ]);
        }
        catch {
            fullMetadata = null;
        }
        // Extract DOM cues for site classification
        const domCues = await page.evaluate(() => {
            const priceCount = document.querySelectorAll('[class*="price"], [itemprop="price"]').length;
            let addToCartCount = 0;
            const allEls = document.querySelectorAll('button, a, input[type="submit"]');
            const cartRe = /add to cart|buy now/i;
            allEls.forEach((el) => {
                if (cartRe.test(el.textContent || ''))
                    addToCartCount++;
            });
            // Repeated class-pattern elements (count > 8), return max count
            const classMap = new Map();
            document.querySelectorAll('body *').forEach((n) => {
                const classes = Array.from(n.classList || []).sort().join('.');
                const key = `${n.tagName}.${classes}`;
                classMap.set(key, (classMap.get(key) || 0) + 1);
            });
            let cardRepeatCount = 0;
            classMap.forEach((count) => {
                if (count > 8 && count > cardRepeatCount)
                    cardRepeatCount = count;
            });
            const paragraphCount = document.querySelectorAll('p').length;
            const codeBlockCount = document.querySelectorAll('pre, code').length;
            const sideNavExists = !!document.querySelector('aside nav, nav[class*="side"], [class*="sidebar"]');
            const formCount = document.querySelectorAll('form').length;
            return {
                priceCount,
                addToCartCount,
                cardRepeatCount,
                paragraphCount,
                codeBlockCount,
                sideNavExists,
                formCount,
            };
        });
        // Build schema from full metadata (or empty defaults)
        const schema = {
            jsonLd: fullMetadata?.jsonLd ?? [],
            microdata: fullMetadata?.microdata ?? [],
            og: fullMetadata?.og ?? {},
            twitter: fullMetadata?.twitter ?? {},
        };
        const meta = {
            title: fullMetadata?.title ?? '',
            description: fullMetadata?.description ?? '',
            favicon: fullMetadata?.favicon ?? '',
            og: fullMetadata?.og ?? {},
            keywords: fullMetadata?.keywords ?? '',
        };
        const techStack = fullMetadata?.techStack ?? [];
        const classification = (0, siteClassifier_1.classifySite)(meta, schema, techStack, url, domCues);
        let hierarchy;
        try {
            hierarchy = await (0, hierarchy_1.extractHierarchy)(page);
        }
        catch {
            hierarchy = { breadcrumbs: [], headingTree: [], sections: [] };
        }
        let relationships;
        try {
            relationships = await (0, hierarchy_1.extractRelationships)(page, url);
        }
        catch {
            relationships = [];
        }
        // Check for a domain-specific plugin
        let hasPlugin = false;
        try {
            const plugin = await (0, plugin_1.loadPluginByDomain)(domain);
            hasPlugin = plugin !== null;
        }
        catch {
            hasPlugin = false;
        }
        const plan = buildCrawlPlan(classification.siteType);
        // Close the browser before kicking off the background crawl
        await engine.close();
        // Try fetching sitemap / robots.txt (best-effort, non-blocking for v1)
        try {
            const baseUrl = `${parsed.protocol}//${parsed.host}`;
            const [robotsRes, sitemapRes] = await Promise.allSettled([
                axios_1.default.get(`${baseUrl}/robots.txt`, { timeout: 5_000 }),
                axios_1.default.get(`${baseUrl}/sitemap.xml`, { timeout: 5_000 }),
            ]);
            if (robotsRes.status === 'fulfilled' && robotsRes.value.status === 200) {
                // TODO: parse robots.txt for sitemap directives and crawl rules
                console.log(`[smartScrape] robots.txt found for ${domain}`);
            }
            if (sitemapRes.status === 'fulfilled' && sitemapRes.value.status === 200) {
                // TODO: parse sitemap.xml and feed URLs into crawl queue
                console.log(`[smartScrape] sitemap.xml found for ${domain}`);
            }
        }
        catch {
            // Sitemap/robots fetch is best-effort; ignore errors
        }
        // Start background crawl
        await (0, crawler_1.startCrawlBackground)({
            startUrl: url,
            maxPages: plan.maxPages,
            maxDepth: plan.maxDepth,
            sameOriginOnly: plan.sameOriginOnly,
            excludePathRegex: plan.excludePathRegex ?? undefined,
            delayMs: plan.delayMs,
            maxScrolls: plan.maxScrolls,
        });
        return {
            domain,
            classification,
            meta,
            hierarchy,
            relationships,
            techStack,
            plan,
            hasPlugin,
        };
    }
    catch (err) {
        await engine.close().catch(() => { });
        throw err;
    }
}
