"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isValidPageUrl = isValidPageUrl;
exports.resolveUrl = resolveUrl;
exports.extractBestImage = extractBestImage;
exports.isMeaningfulTitle = isMeaningfulTitle;
exports.extractBestTitle = extractBestTitle;
exports.extractBestPrice = extractBestPrice;
exports.extractBestPriceAsync = extractBestPriceAsync;
exports.extractBestSnippet = extractBestSnippet;
exports.extractBestSnippetAsync = extractBestSnippetAsync;
exports.collapseWhitespace = collapseWhitespace;
exports.isMeaningfulSnippet = isMeaningfulSnippet;
exports.enrichEntity = enrichEntity;
exports.isJunkBannerText = isJunkBannerText;
exports.extractBestLink = extractBestLink;
exports.normalizeEntityOutput = normalizeEntityOutput;
exports.normalizeJsonLdProduct = normalizeJsonLdProduct;
exports.normalizeJsonLdArticle = normalizeJsonLdArticle;
exports.deepSanitizeNulls = deepSanitizeNulls;
exports.withRetry = withRetry;
exports.waitForDynamicContent = waitForDynamicContent;
const node_url_1 = require("node:url");
const DEAD_URL_RE = /^(?:javascript|mailto|tel|data|blob|about|#)/i;
function isValidPageUrl(href) {
    if (!href || !href.trim())
        return false;
    const t = href.trim();
    if (DEAD_URL_RE.test(t))
        return false;
    if (t === '#' || t === '/')
        return false;
    try {
        const u = new node_url_1.URL(t);
        return /^https?:$/.test(u.protocol);
    }
    catch {
        return true; // relative URL — let resolveUrl handle it
    }
}
function resolveUrl(base, href) {
    try {
        if (!href || !href.trim())
            return '';
        const trimmed = href.trim();
        if (DEAD_URL_RE.test(trimmed))
            return '';
        if (trimmed.startsWith('//')) {
            try {
                const baseUrl = new node_url_1.URL(base);
                return new node_url_1.URL(`${baseUrl.protocol}${trimmed}`).toString();
            }
            catch {
                return '';
            }
        }
        const resolved = new node_url_1.URL(trimmed, base);
        if (!/^https?:$/.test(resolved.protocol))
            return '';
        return resolved.toString();
    }
    catch {
        return '';
    }
}
async function extractBestImage(el, pageUrl) {
    try {
        // Comprehensive: grab the best src from any img inside the element
        // Checks ALL images and picks the best one (largest non-placeholder)
        const bestImg = await el.$$eval('img', (imgs) => {
            const LAZY_ATTRS = [
                'data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-image',
                'data-srcset', 'data-lazy-srcset', 'data-hi-res-src', 'data-zoom-image',
                'data-full-size-image-url', 'data-large_image', 'data-bg-src',
            ];
            const PLACEHOLDER_RE = /placeholder|spacer|blank|pixel|loading|spinner|grey|gray|skeleton/i;
            function pickSrcset(srcset) {
                if (!srcset)
                    return '';
                let best = '';
                let bestW = 0;
                for (const part of srcset.split(',')) {
                    const tokens = part.trim().split(/\s+/);
                    const url = tokens[0] || '';
                    if (!url || url.startsWith('data:'))
                        continue;
                    const w = parseInt((tokens[1] || '').replace('w', ''), 10) || 0;
                    if (w > bestW) {
                        bestW = w;
                        best = url;
                    }
                    else if (!best) {
                        best = url;
                    }
                }
                return best;
            }
            function isRealSrc(src) {
                if (!src || src.startsWith('data:'))
                    return false;
                if (PLACEHOLDER_RE.test(src))
                    return false;
                return true;
            }
            // Collect ALL candidate URLs with a quality score
            const candidates = [];
            for (const img of imgs) {
                const src = img.getAttribute('src') || '';
                const nw = img.naturalWidth || 0;
                const nh = img.naturalHeight || 0;
                const attrW = parseInt(img.getAttribute('width') || '0', 10);
                const attrH = parseInt(img.getAttribute('height') || '0', 10);
                const w = nw || attrW;
                const h = nh || attrH;
                // Skip 1x1 tracking pixels
                if (w === 1 && h === 1)
                    continue;
                // Real src (non-placeholder, non-data-uri)
                if (isRealSrc(src)) {
                    // Score by dimensions: larger = better; unknown dimensions still get a base score
                    const dimScore = (w > 0 && h > 0) ? Math.min(w * h / 1000, 500) : 50;
                    candidates.push({ url: src, score: dimScore });
                }
                // srcset on the img itself
                const srcset = img.getAttribute('srcset') || '';
                const fromSrcset = pickSrcset(srcset);
                if (fromSrcset && isRealSrc(fromSrcset)) {
                    candidates.push({ url: fromSrcset, score: 200 }); // srcset = high res
                }
                // Lazy-load data attributes
                for (const attr of LAZY_ATTRS) {
                    const v = img.getAttribute(attr) || '';
                    if (v && isRealSrc(v)) {
                        // data-srcset needs parsing
                        if (attr.includes('srcset')) {
                            const parsed = pickSrcset(v);
                            if (parsed)
                                candidates.push({ url: parsed, score: 200 });
                        }
                        else {
                            candidates.push({ url: v, score: 150 }); // lazy-loaded = likely the real image
                        }
                    }
                }
            }
            // Pick the highest-scored candidate
            if (candidates.length === 0)
                return '';
            candidates.sort((a, b) => b.score - a.score);
            return candidates[0].url;
        }).catch(() => '');
        if (bestImg)
            return resolveUrl(pageUrl, bestImg);
        // source[srcset] inside <picture> — pick the largest
        const srcsetUrl = await el.$$eval('source[srcset], picture source[srcset]', (sources) => {
            let best = '';
            let bestWidth = 0;
            for (const source of sources) {
                const srcset = source.getAttribute('srcset') || '';
                for (const part of srcset.split(',')) {
                    const tokens = part.trim().split(/\s+/);
                    const url = tokens[0] || '';
                    if (!url || url.startsWith('data:'))
                        continue;
                    const w = parseInt((tokens[1] || '').replace('w', ''), 10) || 0;
                    if (url && w > bestWidth) {
                        bestWidth = w;
                        best = url;
                    }
                    else if (url && !best) {
                        best = url;
                    }
                }
            }
            return best;
        }).catch(() => '');
        if (srcsetUrl)
            return resolveUrl(pageUrl, srcsetUrl);
        // background-image from computed styles (not just inline style attr)
        const bgUrl = await el.$$eval('*', (els) => {
            for (const el of els) {
                // Inline style first (cheapest)
                const inlineStyle = el.getAttribute('style') || '';
                if (inlineStyle.includes('background')) {
                    const m = inlineStyle.match(/background(?:-image)?\s*:\s*[^;]*url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i);
                    if (m && m[1] && !m[1].startsWith('data:'))
                        return m[1];
                }
                // Computed style for elements with background-related classes
                const cls = (el.getAttribute('class') || '').toLowerCase();
                if (cls.match(/image|hero|banner|thumb|photo|bg|cover|poster|media/)) {
                    try {
                        const bg = getComputedStyle(el).backgroundImage;
                        if (bg && bg !== 'none') {
                            const m = bg.match(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i);
                            if (m && m[1] && !m[1].startsWith('data:'))
                                return m[1];
                        }
                    }
                    catch { }
                }
            }
            return null;
        }).catch(() => null);
        if (bgUrl)
            return resolveUrl(pageUrl, bgUrl);
        // noscript fallback — some sites hide real img inside <noscript>
        const noscriptImg = await el.$eval('noscript', (el) => {
            const html = el.innerHTML || '';
            const m = html.match(/src=["']([^"']+)["']/i);
            return m ? m[1] : null;
        }).catch(() => null);
        if (noscriptImg)
            return resolveUrl(pageUrl, noscriptImg);
        // SVG/use pattern — some sites use <svg><use xlink:href> with external image refs
        // Also check for <a> wrapping an image (sometimes images are link children, not card children)
        const linkImg = await el.$eval('a img, a [style*="background"]', (el) => {
            if (el.tagName === 'IMG') {
                return el.getAttribute('data-src') || el.getAttribute('src') || '';
            }
            const style = el.getAttribute('style') || '';
            const m = style.match(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i);
            return m ? m[1] : null;
        }).catch(() => null);
        if (linkImg && !linkImg.startsWith('data:'))
            return resolveUrl(pageUrl, linkImg);
        return '';
    }
    catch {
        return '';
    }
}
const JUNK_TITLE_RE = /^(icon|banner|logo|legal|text|img|image|button|close|menu|nav|header|footer|arrow|chevron|caret|dot|separator|divider|spacer|placeholder|skip|toggle|search|loading|share|print|copy|download|subscribe|sign|log|cookie|accept|dismiss|back to)\b/i;
const JUNK_TITLE_EXACT = new Set([
    'n/a', 'null', 'undefined', '-', '—', '|', '.', ',',
    'support', 'click here', 'read more', 'learn more', 'view more', 'see more', 'more', 'details',
    'skip to content', 'skip to main content', 'skip to main', 'skip to navigation',
    'skip navigation', 'skip to footer', 'skip to search', 'skip nav',
    'main menu', 'main navigation', 'close menu', 'open menu', 'toggle menu', 'toggle navigation',
    'search', 'go to top', 'back to top', 'scroll to top', 'home', 'loading', 'loading...',
    'accept cookies', 'accept all', 'reject all', 'cookie settings', 'manage cookies',
    'share this', 'print this page', 'copy link',
]);
function isMeaningfulTitle(text) {
    if (!text || text.length < 4)
        return false;
    const lower = text.toLowerCase().trim();
    if (JUNK_TITLE_EXACT.has(lower))
        return false;
    if (JUNK_TITLE_RE.test(lower))
        return false;
    // Reject titles that are just numbers or single words with digits (like "icon 3")
    if (/^[a-z]*\s*\d+$/i.test(lower))
        return false;
    // Reject if it looks like a CSS class leaked as text
    if (/^[a-z_-]+$/i.test(lower) && lower.length < 15)
        return false;
    return true;
}
async function extractBestTitle(el) {
    try {
        // h1–h6 first heading
        const heading = await el.$eval('h1, h2, h3, h4, h5, h6', (el) => (el.textContent || '').trim()).catch(() => '');
        if (isMeaningfulTitle(heading))
            return heading;
        // a with substantial text — pick the longest meaningful link text
        const linkText = await el.$$eval('a', (links) => {
            let best = '';
            for (const a of links) {
                const text = (a.textContent || '').trim();
                if (text.length > best.length && text.length >= 8)
                    best = text;
            }
            return best;
        }).catch(() => '');
        if (isMeaningfulTitle(linkText))
            return linkText;
        // [class*="title"], [class*="name"], [data-testid*="title"]
        const classTitle = await el.$eval('[class*="title"], [class*="name"], [data-testid*="title"]', (el) => (el.textContent || '').trim()).catch(() => '');
        if (isMeaningfulTitle(classTitle))
            return classTitle;
        // [itemprop="name"]
        const itempropName = await el.$eval('[itemprop="name"]', (el) => (el.textContent || '').trim()).catch(() => '');
        if (isMeaningfulTitle(itempropName))
            return itempropName;
        // [aria-label] — only if substantial
        const ariaLabel = await el.$eval('[aria-label]', (el) => el.getAttribute('aria-label')?.trim() || '').catch(() => '');
        if (isMeaningfulTitle(ariaLabel) && ariaLabel.length >= 10)
            return ariaLabel;
        return '';
    }
    catch {
        return '';
    }
}
function extractBestPrice(el, fullText) {
    try {
        // We can't await in a non-async function, so we do sync extraction from fullText
        // For element-based extraction, callers should use the async helper below
        return extractPriceFromText(fullText);
    }
    catch {
        return '';
    }
}
async function extractBestPriceAsync(el, fullText) {
    try {
        // [itemprop="price"]
        const itempropPrice = await el.$eval('[itemprop="price"]', (el) => el.getAttribute('content') || (el.textContent || '').trim()).catch(() => '');
        if (itempropPrice)
            return normalizePrice(itempropPrice);
        // .price
        const classPrice = await el.$eval('.price', (el) => (el.textContent || '').trim()).catch(() => '');
        if (classPrice)
            return normalizePrice(classPrice);
        // [class*="price"]
        const wildcardPrice = await el.$eval('[class*="price"]', (el) => (el.textContent || '').trim()).catch(() => '');
        if (wildcardPrice)
            return normalizePrice(wildcardPrice);
        // [data-price]
        const dataPrice = await el.$eval('[data-price]', (el) => el.getAttribute('data-price') || '').catch(() => '');
        if (dataPrice)
            return normalizePrice(dataPrice);
        // [data-product-price], [data-sale-price], [data-amount]
        const dataAttrs = ['data-product-price', 'data-sale-price', 'data-amount'];
        for (const attr of dataAttrs) {
            const val = await el.$eval(`[${attr}]`, (el, a) => el.getAttribute(a) || '', attr).catch(() => '');
            if (val)
                return normalizePrice(val);
        }
        // Common price class names
        const priceClasses = '.product-price, .sale-price, .offer-price, .current-price, .regular-price, [class*="sale"], [class*="offer"], [class*="cost"], [class*="amount"]';
        const classVariantPrice = await el.$eval(priceClasses, (el) => (el.textContent || '').trim()).catch(() => '');
        if (classVariantPrice) {
            const extracted = extractPriceFromText(classVariantPrice);
            if (extracted)
                return extracted;
        }
        // Regex fallback on fullText
        return extractPriceFromText(fullText);
    }
    catch {
        return '';
    }
}
function extractPriceFromText(text) {
    if (!text)
        return '';
    // Strip common prefixes that wrap the price ("Sale price", "From", "Regular price", etc.)
    const cleaned = text.replace(/(?:sale\s*price|regular\s*price|price|from)\s*/gi, '');
    const patterns = [
        // $12.99, €12,99, £12.99, ₹ 1,399, ¥1299 (with optional space after symbol)
        /[$€£₹¥]\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/,
        // 12.99 USD, 12,99 EUR etc.
        /\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?\s?(?:USD|EUR|GBP|INR|JPY|AUD|CAD)/i,
        // USD 12.99, EUR 12,99 etc.
        /(?:USD|EUR|GBP|INR|JPY|AUD|CAD)\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/i,
        // Rs. 1,299 / MRP 1299 / INR 1299
        /(?:rs\.?|mrp|inr)\s*:?\s*\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/i,
    ];
    // Try cleaned text first, then original
    for (const source of [cleaned, text]) {
        for (const re of patterns) {
            const match = source.match(re);
            if (match)
                return normalizePrice(match[0]);
        }
    }
    return '';
}
function normalizePrice(raw) {
    if (!raw)
        return '';
    let price = raw.trim();
    // Strip common label prefixes
    price = price.replace(/^(?:sale\s*price|regular\s*price|price|from)\s*/gi, '').trim();
    // Remove duplicate currency symbols
    price = price.replace(/([$€£₹¥])\1+/g, '$1');
    // Collapse whitespace
    price = price.replace(/\s+/g, ' ');
    return price;
}
function extractBestSnippet(el, fullText) {
    // Sync version using fullText; callers should prefer extractBestSnippetAsync
    try {
        if (fullText) {
            const cleaned = collapseWhitespace(fullText);
            return cleaned.length > 300 ? cleaned.slice(0, 300) : cleaned;
        }
        return '';
    }
    catch {
        return '';
    }
}
async function extractBestSnippetAsync(el, fullText) {
    try {
        const selectors = '[class*="description"], [class*="snippet"], [class*="summary"], p';
        const snippetText = await el.$eval(selectors, (el) => (el.textContent || '').trim()).catch(() => '');
        if (snippetText)
            return collapseWhitespace(snippetText).slice(0, 300);
        // Fallback to fullText truncated to 300 chars
        if (fullText) {
            return collapseWhitespace(fullText).slice(0, 300);
        }
        return '';
    }
    catch {
        return '';
    }
}
function collapseWhitespace(text) {
    return text.replace(/[\s\n\r]+/g, ' ').trim();
}
const collapseWs = collapseWhitespace;
const JUNK_SNIPPET_RE = /^(cookie|accept|privacy|terms|subscribe|sign up|log in|menu|navigation|copyright|©|\d{4}\s)/i;
function isMeaningfulSnippet(text) {
    if (!text || text.length < 15)
        return false;
    const lower = text.toLowerCase().trim();
    if (JUNK_SNIPPET_RE.test(lower))
        return false;
    // Reject if text is mostly non-alphanumeric (navigation artifacts like "| | |")
    const alphaCount = (lower.match(/[a-z0-9]/g) || []).length;
    if (alphaCount / lower.length < 0.4)
        return false;
    return true;
}
function enrichEntity(entity, pageMeta, pageUrl) {
    const result = { ...entity };
    // Fill missing URL from canonical or pageUrl
    if (!result.url) {
        result.url = pageMeta.canonical || pageUrl;
    }
    // Fill missing image from OG / twitter / meta
    if (!result.image) {
        const ogImg = pageMeta.og?.['og:image'] || '';
        const twitterImg = pageMeta.og?.['twitter:image'] || '';
        const imgSrc = ogImg || twitterImg;
        if (imgSrc) {
            result.image = resolveUrl(pageUrl, imgSrc);
        }
    }
    // Fill missing snippet/description from OG or meta description
    if (!result.snippet && !result.description) {
        const ogDesc = pageMeta.og?.['og:description'] || '';
        const metaDesc = pageMeta.description || '';
        const desc = ogDesc || metaDesc;
        if (desc) {
            result.snippet = collapseWhitespace(desc).slice(0, 300);
        }
    }
    return result;
}
const BANNER_JUNK_PATTERNS = [
    /^free shipping/i,
    /^save \d+%/i,
    /^up to \d+% off/i,
    /^limited time/i,
    /^shop now/i,
    /^order now/i,
    /^sign up/i,
    /^subscribe/i,
    /^newsletter/i,
    /^follow us/i,
    /^download our app/i,
    /^customer service/i,
    /^help center/i,
    /^skip to/i,
    /^skip nav/i,
    /^toggle /i,
    /^close /i,
    /^open menu/i,
    /^main menu/i,
    /^accept (all|cookies)/i,
    /^cookie /i,
    /^go to top/i,
    /^back to top/i,
    /^scroll to top/i,
];
function isJunkBannerText(title) {
    if (!title)
        return false;
    const trimmed = title.trim();
    return BANNER_JUNK_PATTERNS.some((re) => re.test(trimmed));
}
async function extractBestLink(el, pageUrl) {
    try {
        // Collect all a[href] candidates, pick the first valid navigable one
        const hrefs = await el.$$eval('a[href]', (links) => links.map((a) => a.getAttribute('href') || '').filter(Boolean)).catch(() => []);
        for (const href of hrefs) {
            if (isValidPageUrl(href)) {
                const resolved = resolveUrl(pageUrl, href);
                if (resolved)
                    return resolved;
            }
        }
        // The element itself if it has href
        const selfHref = await el.evaluate((node) => node.getAttribute?.('href') || '').catch(() => '');
        if (selfHref && isValidPageUrl(selfHref)) {
            const resolved = resolveUrl(pageUrl, selfHref);
            if (resolved)
                return resolved;
        }
        // data-href / data-url fallback
        const dataHref = await el.evaluate((node) => node.getAttribute?.('data-href') || node.getAttribute?.('data-url') || '').catch(() => '');
        if (dataHref && isValidPageUrl(dataHref)) {
            const resolved = resolveUrl(pageUrl, dataHref);
            if (resolved)
                return resolved;
        }
        return '';
    }
    catch {
        return '';
    }
}
function normalizeEntityOutput(entity, pageUrl) {
    try {
        const result = {};
        const urlFields = new Set(['url', 'image', 'href']);
        const snippetFields = new Set(['snippet', 'description']);
        for (const [key, value] of Object.entries(entity)) {
            if (typeof value === 'string') {
                let trimmed = value.trim();
                if (urlFields.has(key) && trimmed) {
                    trimmed = resolveUrl(pageUrl, trimmed);
                }
                if (snippetFields.has(key)) {
                    trimmed = collapseWhitespace(trimmed);
                }
                result[key] = trimmed;
            }
            else if (value === null || value === undefined) {
                result[key] = '';
            }
            else {
                result[key] = value;
            }
        }
        return result;
    }
    catch {
        return entity;
    }
}
function normalizeJsonLdProduct(raw, pageUrl, meta) {
    if (!raw || typeof raw !== 'object') {
        return { type: 'product', title: meta?.title || meta?.og?.['og:title'] || '', url: pageUrl, image: '', price: '', description: '', brand: '', sku: '', sourceJsonLd: raw };
    }
    const offers = Array.isArray(raw.offers) ? raw.offers[0] : raw.offers;
    const imgRaw = raw.image;
    let image = '';
    if (typeof imgRaw === 'string') {
        image = resolveUrl(pageUrl, imgRaw);
    }
    else if (Array.isArray(imgRaw) && imgRaw.length > 0) {
        image = resolveUrl(pageUrl, typeof imgRaw[0] === 'string' ? imgRaw[0] : imgRaw[0]?.url || imgRaw[0]?.contentUrl || '');
    }
    else if (imgRaw && typeof imgRaw === 'object') {
        image = resolveUrl(pageUrl, imgRaw.url || imgRaw.contentUrl || '');
    }
    const price = offers?.price != null
        ? `${offers.priceCurrency || '$'}${offers.price}`
        : '';
    return {
        type: 'product',
        title: collapseWs(raw.name || raw.headline || meta?.og?.['og:title'] || meta?.title || ''),
        url: resolveUrl(pageUrl, raw.url || '') || pageUrl,
        image: image || resolveUrl(pageUrl, meta?.og?.['og:image'] || '') || '',
        price,
        description: collapseWs(raw.description || meta?.og?.['og:description'] || meta?.description || ''),
        brand: typeof raw.brand === 'string' ? raw.brand : (raw.brand?.name || ''),
        sku: raw.sku || '',
        sourceJsonLd: raw,
    };
}
function normalizeJsonLdArticle(raw, pageUrl, meta) {
    if (!raw || typeof raw !== 'object') {
        return { type: 'article', title: meta?.title || meta?.og?.['og:title'] || '', url: pageUrl, image: '', author: '', datePublished: '', description: '', sourceJsonLd: raw };
    }
    let image = '';
    const imgRaw = raw.image;
    if (typeof imgRaw === 'string') {
        image = resolveUrl(pageUrl, imgRaw);
    }
    else if (Array.isArray(imgRaw) && imgRaw.length > 0) {
        image = resolveUrl(pageUrl, typeof imgRaw[0] === 'string' ? imgRaw[0] : imgRaw[0]?.url || '');
    }
    else if (imgRaw && typeof imgRaw === 'object') {
        image = resolveUrl(pageUrl, imgRaw.url || imgRaw.contentUrl || '');
    }
    let author = '';
    if (typeof raw.author === 'string') {
        author = raw.author;
    }
    else if (Array.isArray(raw.author)) {
        author = raw.author.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).join(', ');
    }
    else if (raw.author?.name) {
        author = raw.author.name;
    }
    return {
        type: 'article',
        title: collapseWs(raw.headline || raw.name || meta?.og?.['og:title'] || meta?.title || ''),
        url: resolveUrl(pageUrl, raw.url || raw.mainEntityOfPage?.['@id'] || '') || pageUrl,
        image: image || resolveUrl(pageUrl, meta?.og?.['og:image'] || '') || '',
        author,
        datePublished: raw.datePublished || '',
        dateModified: raw.dateModified || '',
        description: collapseWs(raw.description || meta?.og?.['og:description'] || meta?.description || ''),
        sourceJsonLd: raw,
    };
}
function deepSanitizeNulls(obj) {
    if (obj === null || obj === undefined)
        return '';
    if (typeof obj === 'string')
        return obj;
    if (typeof obj === 'number' || typeof obj === 'boolean')
        return obj;
    if (Array.isArray(obj))
        return obj.map(deepSanitizeNulls);
    if (typeof obj === 'object') {
        const result = {};
        for (const [key, value] of Object.entries(obj)) {
            result[key] = deepSanitizeNulls(value);
        }
        return result;
    }
    return obj;
}
async function withRetry(fn, opts) {
    const retries = opts?.retries ?? 3;
    const baseDelay = opts?.delayMs ?? 1000;
    const label = opts?.label ?? 'withRetry';
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await fn();
        }
        catch (err) {
            lastError = err;
            if (attempt < retries) {
                const delay = baseDelay * Math.pow(2, attempt);
                console.warn(`[${label}] Attempt ${attempt + 1}/${retries + 1} failed, retrying in ${delay}ms...`, err);
                await new Promise((r) => setTimeout(r, delay));
            }
        }
    }
    throw lastError;
}
async function waitForDynamicContent(page, opts) {
    const timeout = opts?.timeout ?? 10000;
    const scrolls = opts?.scrolls ?? 2;
    try {
        await page.waitForLoadState('networkidle', { timeout }).catch(() => { });
        for (let i = 0; i < scrolls; i++) {
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => { });
            await page.waitForTimeout(500);
        }
        // Wait 500ms after final scroll for images to load
        if (scrolls > 0) {
            await page.waitForTimeout(500);
        }
    }
    catch {
        // Never throw — dynamic content wait is best-effort
    }
}
