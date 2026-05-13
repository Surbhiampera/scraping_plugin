import axios from 'axios';
import { URL } from 'node:url';
import { ScraperEngine, extractFullMetadata, detectAccessDenied, stealthRetryNavigation, BlockDetection } from './scraper';
import { classifySite, Classification, SiteType, DomCues } from './siteClassifier';
import { extractHierarchy, extractRelationships, PageHierarchy, Relationship } from './hierarchy';
import { startCrawlBackground, CrawlOptions } from './crawler';
import { loadPluginByDomain } from './plugin';

export type SmartScrapePreview = {
  domain: string;
  classification: Classification;
  meta: {
    title: string;
    description: string;
    favicon: string;
    og: Record<string, string>;
  };
  hierarchy: PageHierarchy;
  relationships: Relationship[];
  techStack: string[];
  plan: CrawlPlan;
  hasPlugin: boolean;
  blocked?: BlockDetection;
};

export type CrawlPlan = {
  maxPages: number;
  maxDepth: number;
  sameOriginOnly: boolean;
  excludePathRegex: string | null;
  maxScrolls: number;
  delayMs: number;
};

const PLAN_BY_SITE_TYPE: Record<SiteType, Omit<CrawlPlan, 'sameOriginOnly' | 'excludePathRegex'>> = {
  ecommerce: { maxPages: 100, maxDepth: 4, maxScrolls: 3, delayMs: 500 },
  content:   { maxPages: 80,  maxDepth: 4, maxScrolls: 0, delayMs: 300 },
  docs:      { maxPages: 100, maxDepth: 5, maxScrolls: 0, delayMs: 200 },
  directory: { maxPages: 60,  maxDepth: 3, maxScrolls: 2, delayMs: 500 },
  company:   { maxPages: 30,  maxDepth: 3, maxScrolls: 0, delayMs: 300 },
  mixed:     { maxPages: 50,  maxDepth: 3, maxScrolls: 1, delayMs: 300 },
};

const DEFAULT_EXCLUDE_PATH_REGEX =
  '(login|logout|signup|register|cart|checkout|account|wishlist|search\\?)';

function buildCrawlPlan(siteType: SiteType): CrawlPlan {
  const base = PLAN_BY_SITE_TYPE[siteType] ?? PLAN_BY_SITE_TYPE.mixed;
  return {
    ...base,
    sameOriginOnly: true,
    excludePathRegex: DEFAULT_EXCLUDE_PATH_REGEX,
  };
}

export async function smartScrapeStart(url: string): Promise<SmartScrapePreview> {
  const parsed = new URL(url);
  const domain = parsed.hostname.replace(/^www\./, '');

  const engine = new ScraperEngine();
  try {
    await engine.init();

    // Navigate with stealth retry on access-denied
    const { page, block } = await stealthRetryNavigation(engine, url);

    // If still blocked after retries, return early with block info
    if (block.blocked) {
      const plan = buildCrawlPlan('mixed');
      await engine.close();
      return {
        domain,
        classification: {
          siteType: 'mixed' as SiteType,
          pageType: 'unknown' as const,
          industryType: 'unknown' as any,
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
    let fullMetadata: Awaited<ReturnType<typeof extractFullMetadata>> | null = null;
    try {
      fullMetadata = await Promise.race([
        extractFullMetadata(page),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('metadata extraction timeout')), 20_000),
        ),
      ]);
    } catch {
      fullMetadata = null;
    }

    // Extract DOM cues for site classification
    const domCues: DomCues = await page.evaluate(() => {
      const priceCount = document.querySelectorAll(
        '[class*="price"], [itemprop="price"]',
      ).length;

      let addToCartCount = 0;
      const allEls = document.querySelectorAll('button, a, input[type="submit"]');
      const cartRe = /add to cart|buy now/i;
      allEls.forEach((el) => {
        if (cartRe.test(el.textContent || '')) addToCartCount++;
      });

      // Repeated class-pattern elements (count > 8), return max count
      const classMap = new Map<string, number>();
      document.querySelectorAll('body *').forEach((n) => {
        const classes = Array.from((n as HTMLElement).classList || []).sort().join('.');
        const key = `${n.tagName}.${classes}`;
        classMap.set(key, (classMap.get(key) || 0) + 1);
      });
      let cardRepeatCount = 0;
      classMap.forEach((count) => {
        if (count > 8 && count > cardRepeatCount) cardRepeatCount = count;
      });

      const paragraphCount = document.querySelectorAll('p').length;
      const codeBlockCount = document.querySelectorAll('pre, code').length;
      const sideNavExists = !!document.querySelector(
        'aside nav, nav[class*="side"], [class*="sidebar"]',
      );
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

    const classification = classifySite(meta, schema, techStack, url, domCues);

    let hierarchy: PageHierarchy;
    try {
      hierarchy = await extractHierarchy(page);
    } catch {
      hierarchy = { breadcrumbs: [], headingTree: [], sections: [] };
    }

    let relationships: Relationship[];
    try {
      relationships = await extractRelationships(page, url);
    } catch {
      relationships = [];
    }

    // Check for a domain-specific plugin
    let hasPlugin = false;
    try {
      const plugin = await loadPluginByDomain(domain);
      hasPlugin = plugin !== null;
    } catch {
      hasPlugin = false;
    }

    const plan = buildCrawlPlan(classification.siteType);

    // Close the browser before kicking off the background crawl
    await engine.close();

    // Try fetching sitemap / robots.txt (best-effort, non-blocking for v1)
    try {
      const baseUrl = `${parsed.protocol}//${parsed.host}`;
      const [robotsRes, sitemapRes] = await Promise.allSettled([
        axios.get(`${baseUrl}/robots.txt`, { timeout: 5_000 }),
        axios.get(`${baseUrl}/sitemap.xml`, { timeout: 5_000 }),
      ]);
      if (robotsRes.status === 'fulfilled' && robotsRes.value.status === 200) {
        // TODO: parse robots.txt for sitemap directives and crawl rules
        // robots.txt found
      }
      if (sitemapRes.status === 'fulfilled' && sitemapRes.value.status === 200) {
        // TODO: parse sitemap.xml and feed URLs into crawl queue
        // sitemap.xml found
      }
    } catch {
      // Sitemap/robots fetch is best-effort; ignore errors
    }

    // Start background crawl
    await startCrawlBackground({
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
  } catch (err) {
    await engine.close().catch(() => {});
    throw err;
  }
}
