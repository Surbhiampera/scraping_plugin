"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.method6_interceptApiPrices = method6_interceptApiPrices;
exports.setupPriceInterception = setupPriceInterception;
exports.extractPriceAllMethods = extractPriceAllMethods;
exports.buildPagePriceCache = buildPagePriceCache;
const robustExtract_1 = require("./robustExtract");
// ─── PRICE REGEX PATTERNS ───
const PRICE_PATTERNS = [
    /[$€£₹¥]\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/,
    /\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?\s?(?:USD|EUR|GBP|INR|JPY|AUD|CAD|SGD|HKD|NZD|SEK|NOK|DKK|CHF|CNY|KRW|BRL|ZAR|MXN|TWD|THB|MYR|PHP|IDR|VND|AED|SAR|PLN|CZK|HUF|TRY|RUB|ILS)/i,
    /(?:USD|EUR|GBP|INR|JPY|AUD|CAD|SGD)\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/i,
    /(?:rs\.?|mrp|inr|rp\.?)\s*:?\s*\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/i,
    /(?:price|cost)\s*:?\s*[$€£₹¥]?\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/i,
];
function extractPriceFromString(text) {
    if (!text)
        return '';
    const cleaned = text.replace(/(?:sale\s*price|regular\s*price|original\s*price|list\s*price|our\s*price|your\s*price|price|from)\s*/gi, '');
    for (const source of [cleaned, text]) {
        for (const re of PRICE_PATTERNS) {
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
    price = price.replace(/^(?:sale\s*price|regular\s*price|price|from)\s*/gi, '').trim();
    price = price.replace(/([$€£₹¥])\1+/g, '$1');
    price = price.replace(/\s+/g, ' ');
    return price;
}
// ─── METHOD 1: CSS Selectors (Primary + Fallback) ───
const PRICE_SELECTORS = [
    '[itemprop="price"]',
    '[itemprop="lowPrice"]',
    '[itemprop="highPrice"]',
    '.price',
    '.product-price',
    '.sale-price',
    '.offer-price',
    '.current-price',
    '.regular-price',
    '.price-item',
    '.price__sale',
    '.price__regular',
    '.price-sale',
    '.price-regular',
    '[class*="price"]',
    '[class*="Price"]',
    '[data-price]',
    '[data-product-price]',
    '[data-sale-price]',
    '[data-amount]',
    '.money',
    '[class*="money"]',
    '.amount',
    '[class*="amount"]',
];
async function method1_selectors(el) {
    for (const sel of PRICE_SELECTORS) {
        const text = await el.$eval(sel, (e) => {
            return e.getAttribute('content') || e.getAttribute('data-price') || e.getAttribute('data-product-price') || e.getAttribute('data-sale-price') || e.getAttribute('data-amount') || (e.textContent || '').trim();
        }).catch(() => '');
        if (text) {
            const price = extractPriceFromString(text);
            if (price)
                return price;
        }
    }
    return '';
}
// ─── METHOD 2: Meta Tags ───
async function method2_metaTags(page) {
    const metaSelectors = [
        'meta[property="product:price:amount"]',
        'meta[property="product:price"]',
        'meta[property="og:price:amount"]',
        'meta[name="price"]',
        'meta[name="product-price"]',
        'meta[property="product:sale_price:amount"]',
    ];
    for (const sel of metaSelectors) {
        const content = await page.$eval(sel, (el) => el.getAttribute('content') || '').catch(() => '');
        if (content) {
            const price = extractPriceFromString(content);
            if (price)
                return price;
            // Meta might have raw number like "1399.00"
            if (/^\d+([.,]\d+)?$/.test(content.trim())) {
                const currency = await page.$eval('meta[property="product:price:currency"], meta[property="og:price:currency"]', (el) => el.getAttribute('content') || '').catch(() => '');
                return currency ? `${currency} ${content.trim()}` : content.trim();
            }
        }
    }
    return '';
}
// ─── METHOD 3: JSON-LD Structured Data (BEST METHOD) ───
async function method3_jsonLd(page) {
    const result = await page.evaluate(() => {
        const scripts = document.querySelectorAll('script[type="application/ld+json"]');
        const products = [];
        function extractProducts(obj) {
            if (!obj || typeof obj !== 'object')
                return;
            if (Array.isArray(obj)) {
                obj.forEach(extractProducts);
                return;
            }
            const type = (obj['@type'] || '').toString().toLowerCase();
            if (type === 'product' || type === 'offer') {
                products.push(obj);
            }
            // Check @graph
            if (Array.isArray(obj['@graph'])) {
                obj['@graph'].forEach(extractProducts);
            }
            // Check itemListElement
            if (Array.isArray(obj.itemListElement)) {
                obj.itemListElement.forEach((item) => {
                    if (item?.item)
                        extractProducts(item.item);
                    else
                        extractProducts(item);
                });
            }
        }
        for (const script of Array.from(scripts)) {
            try {
                const data = JSON.parse(script.textContent || '');
                extractProducts(data);
            }
            catch { }
        }
        return products.map(p => ({
            name: p.name || p.headline || '',
            url: p.url || '',
            price: p.offers?.price ?? p.offers?.lowPrice ?? p.price ?? (Array.isArray(p.offers) ? (p.offers[0]?.price ?? p.offers[0]?.lowPrice ?? '') : ''),
            currency: p.offers?.priceCurrency ?? (Array.isArray(p.offers) ? (p.offers[0]?.priceCurrency ?? '') : ''),
        }));
    });
    const prices = new Map();
    for (const p of result) {
        const priceStr = p.price != null && p.price !== '' ? `${p.currency || ''} ${p.price}`.trim() : '';
        if (priceStr && p.name) {
            prices.set(p.name.toLowerCase().trim(), normalizePrice(priceStr));
        }
        if (priceStr && p.url) {
            prices.set(p.url.toLowerCase().trim(), normalizePrice(priceStr));
        }
    }
    return { prices, products: result };
}
// ─── METHOD 4: Microdata / Schema.org ───
async function method4_microdata(page) {
    const result = await page.evaluate(() => {
        const items = [];
        const scopes = document.querySelectorAll('[itemscope][itemtype*="Product"], [itemscope][itemtype*="Offer"]');
        for (const scope of Array.from(scopes)) {
            const nameEl = scope.querySelector('[itemprop="name"]');
            const priceEl = scope.querySelector('[itemprop="price"]');
            const lowPriceEl = scope.querySelector('[itemprop="lowPrice"]');
            const name = (nameEl?.textContent || '').trim();
            const price = priceEl?.getAttribute('content') || (priceEl?.textContent || '').trim();
            const lowPrice = lowPriceEl?.getAttribute('content') || (lowPriceEl?.textContent || '').trim();
            if (name && (price || lowPrice)) {
                items.push({ name, price: price || lowPrice });
            }
        }
        return items;
    });
    const prices = new Map();
    for (const item of result) {
        prices.set(item.name.toLowerCase().trim(), normalizePrice(item.price));
    }
    return prices;
}
// ─── METHOD 5: Shopify-specific inline product JSON ───
async function method5_shopifyInlineJson(page) {
    const result = await page.evaluate(() => {
        const prices = [];
        // Shopify stores product data in script tags or global variables
        // Method A: Look for window.ShopifyAnalytics or product JSON in script tags
        const scripts = document.querySelectorAll('script:not([src])');
        for (const script of Array.from(scripts)) {
            const text = script.textContent || '';
            // Look for product JSON objects in inline scripts
            const productJsonPatterns = [
                /var\s+(?:meta|product)\s*=\s*(\{[\s\S]*?\});/,
                /"product"\s*:\s*(\{[\s\S]*?\})\s*[,;}\]]/,
                /ShopifyAnalytics\.meta\.product\s*=\s*(\{[\s\S]*?\});/,
            ];
            for (const re of productJsonPatterns) {
                const m = text.match(re);
                if (m) {
                    try {
                        const product = JSON.parse(m[1]);
                        if (product.variants && Array.isArray(product.variants)) {
                            for (const v of product.variants) {
                                const p = v.price || v.compare_at_price;
                                if (p) {
                                    const priceNum = typeof p === 'number' ? p : parseInt(String(p), 10);
                                    const formatted = (priceNum / 100).toFixed(2);
                                    prices.push({
                                        name: (product.title || v.title || '').toLowerCase(),
                                        price: formatted,
                                        url: product.url || '',
                                    });
                                }
                            }
                        }
                        else if (product.price) {
                            const p = typeof product.price === 'number' ? product.price : parseInt(String(product.price), 10);
                            prices.push({
                                name: (product.title || '').toLowerCase(),
                                price: (p / 100).toFixed(2),
                                url: product.url || '',
                            });
                        }
                    }
                    catch { }
                }
            }
            // Look for collections product data (Shopify often puts an array)
            try {
                const collectionMatch = text.match(/var\s+products?\s*=\s*(\[[\s\S]*?\]);/);
                if (collectionMatch) {
                    const arr = JSON.parse(collectionMatch[1]);
                    for (const item of arr) {
                        if (item.price || item.variants?.[0]?.price) {
                            const rawPrice = item.price || item.variants[0].price;
                            const p = typeof rawPrice === 'number' ? rawPrice : parseInt(String(rawPrice), 10);
                            prices.push({
                                name: (item.title || '').toLowerCase(),
                                price: (p / 100).toFixed(2),
                                url: item.url || item.handle || '',
                            });
                        }
                    }
                }
            }
            catch { }
        }
        return prices;
    });
    const priceMap = new Map();
    for (const item of result) {
        if (item.name && item.price) {
            priceMap.set(item.name, normalizePrice(item.price));
        }
        if (item.url && item.price) {
            priceMap.set(item.url.toLowerCase(), normalizePrice(item.price));
        }
    }
    return priceMap;
}
// ─── METHOD 6: Intercept API/XHR Calls ───
async function method6_interceptApiPrices(page) {
    const priceMap = new Map();
    const responses = await page.evaluate(() => {
        // Check if there's cached fetch/XHR data in performance entries
        const resources = performance.getEntriesByType('resource');
        return resources
            .filter(r => r.initiatorType === 'xmlhttprequest' || r.initiatorType === 'fetch')
            .map(r => r.name)
            .filter(url => /product|price|collection|catalog|api/i.test(url));
    }).catch(() => []);
    // Store the intercepted URLs — these can be fetched by the caller if needed
    // For now we return what we have
    return priceMap;
}
// Sets up response interception BEFORE page navigation
function setupPriceInterception(page) {
    const interceptedPrices = new Map();
    page.on('response', async (response) => {
        try {
            const url = response.url();
            const contentType = response.headers()['content-type'] || '';
            if (!contentType.includes('json'))
                return;
            if (!/product|price|collection|catalog|cart|api/i.test(url))
                return;
            const body = await response.json().catch(() => null);
            if (!body)
                return;
            function extractPricesFromJson(obj, depth = 0) {
                if (!obj || typeof obj !== 'object' || depth > 5)
                    return;
                if (Array.isArray(obj)) {
                    obj.forEach(item => extractPricesFromJson(item, depth + 1));
                    return;
                }
                const name = (obj.title || obj.name || obj.product_title || '').toString().toLowerCase().trim();
                const price = obj.price ?? obj.sale_price ?? obj.compare_at_price ?? obj.amount ?? obj.unit_price ?? null;
                if (name && price != null && price !== '') {
                    let priceStr = String(price);
                    // Shopify returns prices in cents
                    if (/^\d+$/.test(priceStr) && parseInt(priceStr, 10) > 100) {
                        const num = parseInt(priceStr, 10);
                        if (num > 100)
                            priceStr = (num / 100).toFixed(2);
                    }
                    interceptedPrices.set(name, priceStr);
                }
                // Recurse into nested objects
                for (const val of Object.values(obj)) {
                    if (val && typeof val === 'object')
                        extractPricesFromJson(val, depth + 1);
                }
            }
            extractPricesFromJson(body);
        }
        catch { }
    });
    return { getPrices: () => interceptedPrices };
}
// ─── METHOD 7: Full-page text scan (outside product containers) ───
async function method7_fullPagePriceScan(page) {
    return page.evaluate(() => {
        // Only scan inside main content area, skip nav/footer/header
        const mainContent = document.querySelector('main, article, [role="main"], .main-content, #content, #main')
            || document.body;
        const text = mainContent.textContent || '';
        const patterns = [
            /[$€£₹¥]\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/,
            /(?:rs\.?|mrp|inr|rp\.?)\s*:?\s*\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?/i,
        ];
        for (const re of patterns) {
            const m = text.match(re);
            if (m)
                return m[0].trim();
        }
        return '';
    }).catch(() => '');
}
// ─── METHOD 8: Shopify /products.json API ───
async function method8_shopifyProductsApi(page, pageUrl) {
    const priceMap = new Map();
    try {
        const parsed = new URL(pageUrl);
        const apiUrl = `${parsed.origin}/products.json?limit=250`;
        const response = await page.evaluate(async (url) => {
            try {
                const res = await fetch(url);
                if (!res.ok)
                    return null;
                return await res.json();
            }
            catch {
                return null;
            }
        }, apiUrl);
        if (response?.products && Array.isArray(response.products)) {
            for (const product of response.products) {
                const title = (product.title || '').toLowerCase().trim();
                const variant = product.variants?.[0];
                const price = variant?.price || product.price;
                if (title && price) {
                    priceMap.set(title, normalizePrice(String(price)));
                    if (product.handle) {
                        priceMap.set(product.handle.toLowerCase(), normalizePrice(String(price)));
                    }
                }
            }
        }
    }
    catch { }
    return priceMap;
}
// ─── RETRY: Wait for price selectors to render (JS-rendered prices) ───
async function waitForPriceSelector(el, page) {
    const selectors = [
        '[itemprop="price"]',
        '.price',
        '[class*="price"]',
        '[data-price]',
    ];
    for (const sel of selectors) {
        try {
            await page.waitForSelector(sel, { timeout: 2000 });
            const text = await page.$eval(sel, (e) => e.getAttribute('content') || e.getAttribute('data-price') || (e.textContent || '').trim()).catch(() => '');
            if (text) {
                const price = extractPriceFromString(text);
                if (price)
                    return price;
            }
        }
        catch { }
    }
    return '';
}
// ─── MASTER: Extract price for a single element using ALL methods ───
async function extractPriceAllMethods(el, page, pageUrl, pagePriceCache) {
    // Layer 1: CSS selectors on the element
    const selectorPrice = await method1_selectors(el);
    if (selectorPrice)
        return selectorPrice;
    // Layer 2: regex scan on element's full text
    const fullText = await el.evaluate((e) => (e.innerText || e.textContent || '').trim()).catch(() => '');
    const regexPrice = extractPriceFromString(fullText);
    if (regexPrice)
        return regexPrice;
    // Layer 3: Match by title/url from page-level caches (JSON-LD, Microdata, Shopify, Meta, API interception)
    if (pagePriceCache && pagePriceCache.size > 0) {
        // Try to match by title
        const title = await el.$eval('h1, h2, h3, h4, h5, h6, a, [class*="title"], [class*="name"], [itemprop="name"]', (e) => (e.textContent || '').trim().toLowerCase()).catch(() => '');
        if (title && pagePriceCache.has(title)) {
            return pagePriceCache.get(title);
        }
        // Fuzzy match: check if any cache key contains/is contained by this title
        if (title) {
            for (const [key, val] of pagePriceCache) {
                if (key === '__page_meta_price__')
                    continue;
                if (key.includes(title) || title.includes(key))
                    return val;
            }
        }
        // Try to match by URL
        const href = await el.$eval('a[href]', (e) => (e.getAttribute('href') || '').toLowerCase()).catch(() => '');
        if (href) {
            const resolvedHref = (0, robustExtract_1.resolveUrl)(pageUrl, href).toLowerCase();
            for (const [key, val] of pagePriceCache) {
                if (key === '__page_meta_price__')
                    continue;
                if (resolvedHref.includes(key) || key.includes(resolvedHref))
                    return val;
            }
        }
    }
    // Layer 4: Wait for price selector to appear (handles JS-rendered prices)
    const waitPrice = await waitForPriceSelector(el, page);
    if (waitPrice)
        return waitPrice;
    // Layer 5: Full-page text scan (scoped to main content, skip nav/footer)
    const scanPrice = await method7_fullPagePriceScan(page);
    if (scanPrice)
        return scanPrice;
    // Layer 6: Last resort — page meta price (for single-product pages)
    if (pagePriceCache?.has('__page_meta_price__')) {
        return pagePriceCache.get('__page_meta_price__');
    }
    return '';
}
// ─── Build page-level price cache from ALL page-level methods ───
async function buildPagePriceCache(page, pageUrl, interceptedPrices) {
    const cache = new Map();
    // Run all page-level methods in parallel
    const [jsonLdResult, microdataResult, shopifyInline, shopifyApi, metaPrice] = await Promise.allSettled([
        method3_jsonLd(page),
        method4_microdata(page),
        method5_shopifyInlineJson(page),
        method8_shopifyProductsApi(page, pageUrl),
        method2_metaTags(page),
    ]);
    // Merge all results into cache (structured data has highest priority)
    if (jsonLdResult.status === 'fulfilled') {
        for (const [k, v] of jsonLdResult.value.prices)
            cache.set(k, v);
    }
    if (microdataResult.status === 'fulfilled') {
        for (const [k, v] of microdataResult.value)
            cache.set(k, v);
    }
    if (shopifyInline.status === 'fulfilled') {
        for (const [k, v] of shopifyInline.value)
            cache.set(k, v);
    }
    if (shopifyApi.status === 'fulfilled') {
        for (const [k, v] of shopifyApi.value)
            cache.set(k, v);
    }
    if (metaPrice.status === 'fulfilled' && metaPrice.value) {
        cache.set('__page_meta_price__', metaPrice.value);
    }
    // Merge intercepted API prices (lower priority — don't overwrite structured data)
    if (interceptedPrices) {
        for (const [k, v] of interceptedPrices) {
            if (!cache.has(k))
                cache.set(k, v);
        }
    }
    return cache;
}
