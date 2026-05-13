"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScraperEngine = void 0;
exports.detectAccessDenied = detectAccessDenied;
exports.guessProvider = guessProvider;
exports.stealthRetryNavigation = stealthRetryNavigation;
exports.extractFullMetadata = extractFullMetadata;
exports.autoDetectListItems = autoDetectListItems;
exports.extractBySelectors = extractBySelectors;
const playwright_1 = require("playwright");
// ─── Access-denied / bot-block detection ───
const BLOCKED_TITLE_RE = /access denied|403 forbidden|blocked|attention required|just a moment|checking your browser|pardon our interruption|please verify|are you a robot|robot check|captcha|security check|bot detection/i;
const BLOCKED_BODY_RE = /access denied|you have been blocked|automated access|unusual traffic|verify you are a human|complete the captcha|enable javascript and cookies|please enable cookies|ray id|cloudflare|incapsula|distil|datadome|perimeterx|akamai|sucuri/i;
async function detectAccessDenied(page) {
    try {
        const title = await page.title().catch(() => '');
        const bodyText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 3000)).catch(() => '');
        const h1 = await page.$eval('h1', (el) => (el.textContent || '').trim()).catch(() => '');
        const headingCount = await page.$$eval('h1,h2,h3,h4,h5,h6', (els) => els.length).catch(() => 0);
        const paragraphCount = await page.$$eval('p', (els) => els.length).catch(() => 0);
        const linkCount = await page.$$eval('a[href]', (els) => els.length).catch(() => 0);
        // Check title
        if (BLOCKED_TITLE_RE.test(title)) {
            return { blocked: true, reason: `title: "${title}"`, provider: guessProvider(bodyText) };
        }
        // Check H1
        if (BLOCKED_TITLE_RE.test(h1)) {
            return { blocked: true, reason: `h1: "${h1}"`, provider: guessProvider(bodyText) };
        }
        // Check body content for block signatures
        if (BLOCKED_BODY_RE.test(bodyText)) {
            // Only flag as blocked if the page is also very thin (few headings, links)
            if (headingCount <= 3 && linkCount <= 10 && paragraphCount <= 5) {
                return { blocked: true, reason: 'body contains block signature with minimal content', provider: guessProvider(bodyText) };
            }
        }
        // Heuristic: extremely thin page with just an error heading
        if (headingCount <= 1 && paragraphCount <= 2 && linkCount <= 3) {
            const thinText = (title + ' ' + h1 + ' ' + bodyText).toLowerCase();
            if (/denied|forbidden|blocked|captcha|verify|robot/i.test(thinText)) {
                return { blocked: true, reason: 'very thin page with access-denied language', provider: guessProvider(bodyText) };
            }
        }
        return { blocked: false, reason: '', provider: '' };
    }
    catch {
        return { blocked: false, reason: '', provider: '' };
    }
}
function guessProvider(text) {
    const lower = text.toLowerCase();
    if (lower.includes('cloudflare') || lower.includes('ray id'))
        return 'cloudflare';
    if (lower.includes('incapsula') || lower.includes('imperva'))
        return 'imperva';
    if (lower.includes('datadome'))
        return 'datadome';
    if (lower.includes('perimeterx') || lower.includes('human challenge'))
        return 'perimeterx';
    if (lower.includes('akamai'))
        return 'akamai';
    if (lower.includes('distil'))
        return 'distil';
    if (lower.includes('sucuri'))
        return 'sucuri';
    return 'unknown';
}
async function stealthRetryNavigation(engine, url, opts) {
    const maxRetries = opts?.maxRetries ?? 3;
    // First attempt with the existing page
    let page = await engine.newPage();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const httpStatus = response?.status() ?? 0;
    await page.waitForLoadState('networkidle').catch(() => { });
    // Treat 403/503/429 as blocked even if page content looks normal
    if (httpStatus === 403 || httpStatus === 503 || httpStatus === 429) {
        const block = { blocked: true, reason: `HTTP ${httpStatus}`, provider: guessProvider(await page.evaluate(() => (document.body?.innerText || '').slice(0, 1000)).catch(() => '')) };
        // Skip straight to stealth retries
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            console.warn(`[scraper] HTTP ${httpStatus} detected, stealth retry ${attempt}/${maxRetries}...`);
            await page.context().close().catch(() => { });
            await new Promise((r) => setTimeout(r, 2000 * attempt + Math.random() * 2000));
            page = await engine.newStealthPage(attempt);
            const retryResp = await page.goto(url, {
                waitUntil: 'domcontentloaded',
                timeout: 30_000,
                referer: `https://www.google.com/search?q=${encodeURIComponent(new URL(url).hostname)}`,
            });
            await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => { });
            await page.waitForTimeout(2000 + attempt * 1000);
            const retryStatus = retryResp?.status() ?? 0;
            if (retryStatus >= 200 && retryStatus < 400) {
                const recheck = await detectAccessDenied(page);
                if (!recheck.blocked)
                    return { page, block: recheck };
            }
        }
        return { page, block };
    }
    let block = await detectAccessDenied(page);
    if (!block.blocked)
        return { page, block };
    // Retry with increasing stealth
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        console.warn(`[scraper] Access denied detected (${block.provider}), stealth retry ${attempt}/${maxRetries}...`);
        await page.context().close().catch(() => { });
        // Progressive delay — appear more human
        await new Promise((r) => setTimeout(r, 2000 * attempt + Math.random() * 2000));
        page = await engine.newStealthPage(attempt);
        // Navigate with a referer to look like a real click
        await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: 30_000,
            referer: `https://www.google.com/search?q=${encodeURIComponent(new URL(url).hostname)}`,
        });
        // Wait longer on retries — let challenge scripts complete
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => { });
        await page.waitForTimeout(2000 + attempt * 1000);
        block = await detectAccessDenied(page);
        if (!block.blocked)
            return { page, block };
    }
    // All retries exhausted — return last attempt with block info
    return { page, block };
}
const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
];
const VIEWPORTS = [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 1536, height: 864 },
    { width: 1440, height: 900 },
    { width: 1680, height: 1050 },
    { width: 2560, height: 1440 },
];
class ScraperEngine {
    browser;
    async init(opts = {}) {
        const headless = (process.env.PLAYWRIGHT_HEADLESS || 'true') === 'true';
        const proxy = opts.proxy || process.env.PROXY_URL || undefined;
        this.browser = await playwright_1.chromium.launch({
            headless,
            proxy: proxy ? { server: proxy } : undefined,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--disable-features=IsolateOrigins,site-per-process',
                '--disable-site-isolation-trials',
                '--disable-web-security',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-accelerated-2d-canvas',
                '--disable-gpu',
                '--window-size=1920,1080',
                '--start-maximized',
                '--disable-infobars',
                '--lang=en-US,en',
            ],
        });
    }
    async newPage() {
        if (!this.browser)
            throw new Error('Browser not initialized');
        const ua = USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
        const viewport = VIEWPORTS[Math.floor(Math.random() * VIEWPORTS.length)];
        const ctx = await this.browser.newContext({
            userAgent: ua,
            viewport,
            locale: 'en-US',
            extraHTTPHeaders: {
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept-Encoding': 'gzip, deflate, br',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Sec-Fetch-User': '?1',
                'Upgrade-Insecure-Requests': '1',
            },
        });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
            // Hide webdriver flag
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            delete navigator.__proto__.webdriver;
            // Realistic plugins
            Object.defineProperty(navigator, 'plugins', {
                get: () => {
                    const plugins = [
                        { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
                        { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
                        { name: 'Native Client', filename: 'internal-nacl-plugin', description: '' },
                    ];
                    plugins.length = 3;
                    plugins.item = (i) => plugins[i];
                    plugins.namedItem = (name) => plugins.find(p => p.name === name);
                    plugins.refresh = () => { };
                    return plugins;
                },
            });
            Object.defineProperty(navigator, 'languages', {
                get: () => ['en-US', 'en'],
            });
            // Chrome object mock
            window.chrome = {
                runtime: { connect: () => { }, sendMessage: () => { } },
                loadTimes: () => ({}),
                csi: () => ({}),
            };
            // Permissions API mock
            const originalQuery = window.navigator.permissions?.query;
            if (originalQuery) {
                window.navigator.permissions.query = (params) => params.name === 'notifications'
                    ? Promise.resolve({ state: 'prompt', onchange: null })
                    : originalQuery.call(window.navigator.permissions, params);
            }
            // WebGL vendor/renderer
            const getParam = WebGLRenderingContext.prototype.getParameter;
            WebGLRenderingContext.prototype.getParameter = function (param) {
                if (param === 37445)
                    return 'Intel Inc.';
                if (param === 37446)
                    return 'Intel Iris OpenGL Engine';
                return getParam.call(this, param);
            };
            // Hide automation-related properties
            const originalGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
            Object.getOwnPropertyDescriptor = function (obj, prop) {
                if (prop === 'webdriver' && obj === navigator)
                    return undefined;
                return originalGetOwnPropertyDescriptor.call(Object, obj, prop);
            };
        });
        return page;
    }
    async newStealthPage(level = 0) {
        if (!this.browser)
            throw new Error('Browser not initialized');
        const ua = USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
        const viewport = VIEWPORTS[Math.floor(Math.random() * VIEWPORTS.length)];
        const ctx = await this.browser.newContext({
            userAgent: ua,
            viewport,
            locale: 'en-US',
            timezoneId: 'America/New_York',
            geolocation: { latitude: 40.7128, longitude: -74.006 },
            permissions: ['geolocation'],
            javaScriptEnabled: true,
            extraHTTPHeaders: {
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept-Encoding': 'gzip, deflate, br',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': level >= 2 ? 'same-origin' : 'none',
                'Sec-Fetch-User': '?1',
                'Upgrade-Insecure-Requests': '1',
                'Cache-Control': 'max-age=0',
                'Sec-Ch-Ua': '"Chromium";v="122", "Not(A:Brand";v="24", "Google Chrome";v="122"',
                'Sec-Ch-Ua-Mobile': '?0',
                'Sec-Ch-Ua-Platform': '"Windows"',
            },
        });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
            // Hide webdriver
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            // Realistic plugins array
            Object.defineProperty(navigator, 'plugins', {
                get: () => {
                    const plugins = [
                        { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
                        { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
                        { name: 'Native Client', filename: 'internal-nacl-plugin', description: '' },
                    ];
                    plugins.length = 3;
                    plugins.item = (i) => plugins[i];
                    plugins.namedItem = (name) => plugins.find(p => p.name === name);
                    plugins.refresh = () => { };
                    return plugins;
                },
            });
            Object.defineProperty(navigator, 'languages', {
                get: () => ['en-US', 'en'],
            });
            // Chrome runtime mock
            window.chrome = {
                runtime: { connect: () => { }, sendMessage: () => { } },
                loadTimes: () => ({}),
                csi: () => ({}),
            };
            // Permissions API
            const originalQuery = window.navigator.permissions?.query;
            if (originalQuery) {
                window.navigator.permissions.query = (params) => params.name === 'notifications'
                    ? Promise.resolve({ state: 'prompt', onchange: null })
                    : originalQuery.call(window.navigator.permissions, params);
            }
            // WebGL vendor/renderer
            const getParam = WebGLRenderingContext.prototype.getParameter;
            WebGLRenderingContext.prototype.getParameter = function (param) {
                if (param === 37445)
                    return 'Intel Inc.';
                if (param === 37446)
                    return 'Intel Iris OpenGL Engine';
                return getParam.call(this, param);
            };
        });
        return page;
    }
    async close() {
        await this.browser?.close();
    }
}
exports.ScraperEngine = ScraperEngine;
async function extractFullMetadata(page) {
    const url = page.url();
    let pageOrigin = '';
    try {
        pageOrigin = new URL(url).origin;
    }
    catch { }
    const title = await page.title();
    const [description, canonical, charset, viewportMeta, robots, author, keywords, generator, language, favicon,] = await Promise.all([
        page.$eval('meta[name="description"]', (el) => el.content).catch(() => ''),
        page.$eval('link[rel="canonical"]', (el) => el.href).catch(() => ''),
        page.$eval('meta[charset]', (el) => el.getAttribute('charset') || '').catch(() => page.$eval('meta[http-equiv="Content-Type"]', (el) => {
            const c = el.getAttribute('content') || '';
            const m = c.match(/charset=([^\s;]+)/i);
            return m ? m[1] : '';
        }).catch(() => '')),
        page.$eval('meta[name="viewport"]', (el) => el.content).catch(() => ''),
        page.$eval('meta[name="robots"]', (el) => el.content).catch(() => ''),
        page.$eval('meta[name="author"]', (el) => el.content).catch(() => ''),
        page.$eval('meta[name="keywords"]', (el) => el.content).catch(() => ''),
        page.$eval('meta[name="generator"]', (el) => el.content).catch(() => ''),
        page.$eval('html', (el) => el.getAttribute('lang') || '').catch(() => ''),
        page.$eval('link[rel="icon"], link[rel="shortcut icon"]', (el) => el.href).catch(() => ''),
    ]);
    const og = Object.fromEntries(await page.$$eval('meta[property^="og:"]', (ms) => ms.map((m) => [m.getAttribute('property'), m.getAttribute('content') || ''])));
    const twitter = Object.fromEntries(await page.$$eval('meta[name^="twitter:"]', (ms) => ms.map((m) => [m.getAttribute('name'), m.getAttribute('content') || ''])));
    const jsonLd = await page.$$eval('script[type="application/ld+json"]', (els) => els
        .map((el) => {
        try {
            return JSON.parse(el.textContent || '');
        }
        catch {
            return null;
        }
    })
        .filter(Boolean));
    const microdata = await page.$$eval('[itemscope]', (scopes) => {
        function extractItem(scope) {
            const obj = {};
            const type = scope.getAttribute('itemtype') || '';
            obj.type = type.split('/').pop() || '';
            const props = {};
            for (const p of Array.from(scope.querySelectorAll('[itemprop]'))) {
                if (p.closest('[itemscope]') !== scope && p.hasAttribute('itemscope'))
                    continue;
                const name = p.getAttribute('itemprop') || '';
                if (!name)
                    continue;
                let val;
                if (p.hasAttribute('itemscope')) {
                    val = extractItem(p);
                }
                else {
                    val = (p.getAttribute('content') ||
                        p.getAttribute('href') ||
                        p.getAttribute('src') ||
                        p.textContent ||
                        '').trim();
                }
                if (props[name]) {
                    props[name] = [].concat(props[name], val);
                }
                else {
                    props[name] = val;
                }
            }
            obj.props = props;
            return obj;
        }
        return scopes
            .filter((s) => !s.parentElement?.closest('[itemscope]'))
            .map((s) => extractItem(s));
    });
    const alternates = await page.$$eval('link[rel="alternate"]', (els) => els.map((el) => ({
        href: el.getAttribute('href') || '',
        hreflang: el.getAttribute('hreflang') || '',
        type: el.getAttribute('type') || '',
    })));
    const feeds = await page.$$eval('link[type="application/rss+xml"], link[type="application/atom+xml"]', (els) => els.map((el) => ({
        href: el.getAttribute('href') || '',
        type: el.getAttribute('type') || '',
        title: el.getAttribute('title') || '',
    })));
    const stylesheets = await page.$$eval('link[rel="stylesheet"]', (els) => els.map((el) => el.href).filter(Boolean));
    const scripts = await page.$$eval('script[src]', (els) => els.map((el) => el.src).filter(Boolean));
    const images = await page.$$eval('img', (els) => els.map((el) => ({
        src: el.getAttribute('src') || el.getAttribute('data-src') || '',
        alt: el.getAttribute('alt') || '',
        width: el.getAttribute('width') || '',
        height: el.getAttribute('height') || '',
        srcset: el.getAttribute('srcset') || '',
    })));
    const links = await page.$$eval('a[href]', (els) => els.map((el) => {
        const href = el.getAttribute('href') || '';
        return {
            href,
            text: (el.textContent || '').trim().slice(0, 200),
            rel: el.getAttribute('rel') || '',
            title: el.getAttribute('title') || '',
            isExternal: false, // will be computed outside eval
        };
    }));
    for (const link of links) {
        try {
            link.isExternal = !!pageOrigin && new URL(link.href, url).origin !== pageOrigin;
        }
        catch {
            link.isExternal = false;
        }
    }
    const headings = await page.$$eval('h1,h2,h3,h4,h5,h6', (els) => els.map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || '').trim(),
    })));
    const tables = await page.$$eval('table', (ts) => ts.map((t) => {
        const headers = Array.from(t.querySelectorAll('thead th, tr:first-child th')).map((th) => (th.textContent || '').trim());
        const rows = Array.from(t.querySelectorAll('tbody tr, tr'))
            .filter((tr) => tr.querySelector('td'))
            .map((tr) => {
            const cells = Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent || '').trim());
            const obj = {};
            if (headers.length === cells.length && headers.length) {
                headers.forEach((h, i) => (obj[h] = cells[i]));
            }
            else {
                cells.forEach((c, i) => (obj[`col${i}`] = c));
            }
            return obj;
        });
        return { headers, rows };
    }));
    const forms = await page.$$eval('form', (fs) => fs.map((f) => ({
        action: f.getAttribute('action') || '',
        method: (f.getAttribute('method') || 'get').toUpperCase(),
        inputs: Array.from(f.querySelectorAll('input, select, textarea')).map((inp) => ({
            name: inp.getAttribute('name') || '',
            type: inp.getAttribute('type') || inp.tagName.toLowerCase(),
            id: inp.getAttribute('id') || '',
            placeholder: inp.getAttribute('placeholder') || '',
        })),
    })));
    const videos = await page.$$eval('video, iframe[src*="youtube"], iframe[src*="vimeo"], iframe[src*="dailymotion"], iframe[src*="player"]', (els) => els.map((el) => ({
        src: el.getAttribute('src') || el.querySelector?.('source')?.getAttribute?.('src') || '',
        type: el.tagName.toLowerCase() === 'video' ? 'video' : 'iframe',
        title: el.getAttribute('title') || '',
    })));
    const pageText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
    const emailMatches = pageText.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [];
    const emails = [...new Set(emailMatches)];
    const phoneMatches = pageText.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}/g) || [];
    const phones = [...new Set(phoneMatches.filter((p) => p.replace(/\D/g, '').length >= 7))];
    const socialDomains = [
        'facebook.com',
        'twitter.com',
        'x.com',
        'instagram.com',
        'linkedin.com',
        'youtube.com',
        'tiktok.com',
        'pinterest.com',
        'github.com',
        'reddit.com',
    ];
    const socialLinks = [
        ...new Set(links
            .filter((l) => socialDomains.some((d) => l.href.includes(d)))
            .map((l) => l.href)),
    ];
    const techStack = [];
    if (generator)
        techStack.push(generator);
    const techPatterns = [
        [/jquery/i, 'jQuery'],
        [/react/i, 'React'],
        [/angular/i, 'Angular'],
        [/vue/i, 'Vue.js'],
        [/next/i, 'Next.js'],
        [/nuxt/i, 'Nuxt.js'],
        [/gatsby/i, 'Gatsby'],
        [/wordpress/i, 'WordPress'],
        [/shopify/i, 'Shopify'],
        [/bootstrap/i, 'Bootstrap'],
        [/tailwind/i, 'Tailwind CSS'],
        [/google-analytics|gtag/i, 'Google Analytics'],
        [/gtm\.js/i, 'Google Tag Manager'],
        [/cloudflare/i, 'Cloudflare'],
        [/webpack/i, 'Webpack'],
        [/vite/i, 'Vite'],
    ];
    const allSrcText = scripts.join(' ') + ' ' + stylesheets.join(' ');
    for (const [re, name] of techPatterns) {
        if (re.test(allSrcText) && !techStack.includes(name)) {
            techStack.push(name);
        }
    }
    const performance = await page
        .evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        if (!nav)
            return {};
        return {
            dnsLookup: Math.round(nav.domainLookupEnd - nav.domainLookupStart),
            tcpConnect: Math.round(nav.connectEnd - nav.connectStart),
            ttfb: Math.round(nav.responseStart - nav.requestStart),
            responseTime: Math.round(nav.responseEnd - nav.responseStart),
            domInteractive: Math.round(nav.domInteractive - nav.startTime),
            domContentLoaded: Math.round(nav.domContentLoadedEventEnd - nav.startTime),
            loadComplete: Math.round(nav.loadEventEnd - nav.startTime),
        };
    })
        .catch(() => ({}));
    return {
        title,
        description,
        canonical,
        charset,
        viewport: viewportMeta,
        robots,
        author,
        keywords,
        generator,
        language,
        favicon,
        og,
        twitter,
        jsonLd,
        microdata,
        alternates,
        feeds,
        stylesheets,
        scripts,
        images,
        links,
        headings,
        tables,
        forms,
        videos,
        emails,
        phones,
        socialLinks,
        techStack,
        performance,
    };
}
async function autoDetectListItems(page) {
    // Basic heuristic: find repeated cards or rows
    const items = await page.$$eval('body *', (nodes) => {
        const map = new Map();
        for (const n of nodes) {
            const key = `${n.tagName}.${Array.from(n.classList).sort().join('.')}`;
            map.set(key, (map.get(key) || 0) + 1);
        }
        const candidates = Array.from(map.entries()).filter(([, count]) => count > 5);
        return candidates.map(([k]) => k);
    });
    return items;
}
async function extractBySelectors(page, selectors) {
    const data = {};
    for (const [key, sel] of Object.entries(selectors)) {
        try {
            data[key] = await page.$eval(sel, (el) => el.innerText?.trim?.() || el.textContent?.trim?.() || '');
        }
        catch {
            data[key] = '';
        }
    }
    return [data];
}
