"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyzeDocument = analyzeDocument;
const industryTaxonomy_1 = require("../taxonomy/industryTaxonomy");
const common_1 = require("../../models/common");
const plugin_1 = require("../plugin");
// ─── Regex patterns ───
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const URL_RE = /https?:\/\/[^\s<>"')\]},]+/gi;
const DOMAIN_RE = /(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|org|net|io|co|in|uk|de|fr|edu|gov|mil|us|ca|au|jp)(?:\.[a-z]{2})?)/gi;
const SKU_RE = /\b(?:sku|model|part\s*(?:no|number|#)|item\s*(?:no|number|#)|upc|ean|isbn|asin)\s*[:#]?\s*([A-Z0-9][A-Z0-9._-]{3,20})\b/gi;
// Known brand dictionaries (expandable)
const BRAND_HINTS = {
    automotive: ['toyota', 'honda', 'ford', 'bmw', 'mercedes', 'audi', 'hyundai', 'kia', 'tesla', 'chevrolet', 'nissan', 'volkswagen', 'mazda', 'subaru', 'lexus', 'porsche', 'ferrari', 'lamborghini', 'harley-davidson', 'yamaha', 'kawasaki', 'ducati', 'suzuki', 'hero', 'bajaj', 'royal enfield', 'tata', 'mahindra', 'maruti'],
    electronics: ['apple', 'samsung', 'sony', 'lg', 'panasonic', 'philips', 'bosch', 'siemens', 'intel', 'amd', 'nvidia', 'asus', 'dell', 'hp', 'lenovo', 'acer', 'msi', 'logitech', 'corsair', 'razer', 'jbl', 'bose', 'sennheiser', 'dyson', 'whirlpool', 'haier', 'godrej', 'voltas', 'daikin', 'havells', 'crompton'],
    fashion: ['nike', 'adidas', 'puma', 'reebok', 'levi\'s', 'zara', 'h&m', 'uniqlo', 'gucci', 'prada', 'louis vuitton', 'versace', 'armani', 'ralph lauren', 'tommy hilfiger', 'calvin klein', 'gap', 'old navy', 'forever 21', 'mango'],
    beauty: ['l\'oreal', 'maybelline', 'mac', 'lakme', 'nivea', 'dove', 'garnier', 'neutrogena', 'clinique', 'estee lauder', 'olay', 'pond\'s', 'the body shop', 'bath & body works', 'colgate', 'oral-b', 'gillette'],
    food: ['nestle', 'unilever', 'pepsico', 'coca-cola', 'kellogg', 'kraft', 'heinz', 'mondelez', 'cadbury', 'amul', 'britannia', 'parle', 'itc', 'haldiram', 'mcdonald', 'domino', 'pizza hut', 'starbucks', 'dunkin'],
    healthcare: ['pfizer', 'johnson & johnson', 'novartis', 'roche', 'abbvie', 'merck', 'bayer', 'glaxosmithkline', 'astrazeneca', 'cipla', 'sun pharma', 'dr. reddy', 'lupin', 'apollo', 'fortis', 'medanta'],
    jewelry: ['tiffany', 'cartier', 'swarovski', 'pandora', 'tanishq', 'kalyan', 'malabar', 'joyalukkas', 'blue nile', 'de beers'],
    furniture: ['ikea', 'ashley', 'wayfair', 'pottery barn', 'crate & barrel', 'west elm', 'restoration hardware', 'urban ladder', 'pepperfry', 'fabindia'],
};
// Category patterns (label-value extraction)
const CATEGORY_PATTERNS = [
    /(?:category|department|section|type|class)\s*[:#]\s*([A-Za-z][A-Za-z\s&,/]{2,50})/gi,
    /(?:industry|sector|vertical|domain|segment)\s*[:#]\s*([A-Za-z][A-Za-z\s&,/]{2,50})/gi,
];
// ─── Entity extraction ───
function extractEntities(doc) {
    const text = doc.text;
    const lowerText = text.toLowerCase();
    // URLs
    const urls = [...new Set(doc.urls)];
    // Domains (from URLs + emails)
    const domains = [];
    for (const url of urls) {
        try {
            const domain = new URL(url).hostname.replace(/^www\./, '');
            if (!domains.includes(domain))
                domains.push(domain);
        }
        catch {
            // skip malformed URLs
        }
    }
    // Emails
    const emailMatches = text.match(EMAIL_RE) || [];
    const emails = [...new Set(emailMatches)];
    for (const email of emails) {
        const domain = email.split('@')[1];
        if (domain && !domains.includes(domain) && !domain.includes('gmail') && !domain.includes('yahoo') && !domain.includes('hotmail') && !domain.includes('outlook')) {
            domains.push(domain);
        }
    }
    // Bare domains
    const domainMatches = text.match(DOMAIN_RE) || [];
    for (const d of domainMatches) {
        const clean = d.replace(/^www\./, '').toLowerCase();
        if (!domains.includes(clean))
            domains.push(clean);
    }
    // Brands (match against known brand lists)
    const brands = [];
    for (const [, brandList] of Object.entries(BRAND_HINTS)) {
        for (const brand of brandList) {
            if (lowerText.includes(brand) && !brands.includes(brand)) {
                brands.push(brand);
            }
        }
    }
    // Categories
    const categories = [];
    for (const re of CATEGORY_PATTERNS) {
        let match;
        while ((match = re.exec(text)) !== null) {
            const cat = match[1].trim();
            if (cat && !categories.includes(cat))
                categories.push(cat);
        }
    }
    // Product codes / SKUs
    const productCodes = [];
    let skuMatch;
    while ((skuMatch = SKU_RE.exec(text)) !== null) {
        const code = skuMatch[1].trim();
        if (code && !productCodes.includes(code))
            productCodes.push(code);
    }
    return { brands, urls, domains, categories, emails, productCodes };
}
// ─── Website candidate scoring ───
async function scoreWebsiteCandidates(entities, classification) {
    const candidates = [];
    const seenDomains = new Set();
    // Score explicit URLs
    for (const url of entities.urls) {
        let domain;
        try {
            domain = new URL(url).hostname.replace(/^www\./, '');
        }
        catch {
            continue;
        }
        if (seenDomains.has(domain))
            continue;
        seenDomains.add(domain);
        let score = 5; // explicit URL = high base score
        const reasons = ['explicit-url'];
        // Boost if domain appears multiple times
        const domainCount = entities.urls.filter((u) => {
            try {
                return new URL(u).hostname.replace(/^www\./, '') === domain;
            }
            catch {
                return false;
            }
        }).length;
        if (domainCount > 2) {
            score += 2;
            reasons.push(`mentioned-${domainCount}x`);
        }
        // Check for existing plugin
        let hasPlugin = false;
        try {
            const plugin = await (0, plugin_1.loadPluginByDomain)(domain);
            hasPlugin = plugin !== null;
            if (hasPlugin) {
                score += 3;
                reasons.push('has-plugin');
            }
        }
        catch { }
        // Check for existing config
        let hasConfig = false;
        try {
            const config = await common_1.ScrapingConfig.findOne({ website: domain });
            hasConfig = config !== null;
            if (hasConfig) {
                score += 2;
                reasons.push('has-config');
            }
        }
        catch { }
        candidates.push({ url, domain, score, reasons, hasPlugin, hasConfig });
    }
    // Score domains from emails
    for (const domain of entities.domains) {
        if (seenDomains.has(domain))
            continue;
        seenDomains.add(domain);
        let score = 2;
        const reasons = ['domain-from-email-or-text'];
        let hasPlugin = false;
        try {
            const plugin = await (0, plugin_1.loadPluginByDomain)(domain);
            hasPlugin = plugin !== null;
            if (hasPlugin) {
                score += 3;
                reasons.push('has-plugin');
            }
        }
        catch { }
        let hasConfig = false;
        try {
            const config = await common_1.ScrapingConfig.findOne({ website: domain });
            hasConfig = config !== null;
            if (hasConfig) {
                score += 2;
                reasons.push('has-config');
            }
        }
        catch { }
        candidates.push({
            url: `https://${domain}`,
            domain,
            score,
            reasons,
            hasPlugin,
            hasConfig,
        });
    }
    // Sort by score descending
    candidates.sort((a, b) => b.score - a.score);
    return candidates;
}
// ─── Summary generation ───
function generateSummary(doc, classification, entities) {
    const parts = [];
    parts.push(`Document: ${doc.filename} (${doc.type})`);
    parts.push(`Industry: ${classification.industryType} (${Math.round(classification.confidence * 100)}% confidence)`);
    if (entities.brands.length)
        parts.push(`Brands: ${entities.brands.slice(0, 5).join(', ')}`);
    if (entities.urls.length)
        parts.push(`URLs found: ${entities.urls.length}`);
    if (entities.domains.length)
        parts.push(`Domains: ${entities.domains.slice(0, 5).join(', ')}`);
    if (entities.categories.length)
        parts.push(`Categories: ${entities.categories.slice(0, 3).join(', ')}`);
    if (entities.productCodes.length)
        parts.push(`Product codes: ${entities.productCodes.slice(0, 5).join(', ')}`);
    return parts.join(' | ');
}
// ─── MASTER: Analyze a parsed document ───
async function analyzeDocument(doc) {
    // 1. Extract entities
    const entities = extractEntities(doc);
    // 2. Classify industry
    const classification = (0, industryTaxonomy_1.classifyIndustry)(doc.text, doc.urls[0] || '', undefined);
    // 3. Score website candidates
    const websiteCandidates = await scoreWebsiteCandidates(entities, classification);
    // 4. Generate summary
    const summary = generateSummary(doc, classification, entities);
    return { classification, entities, websiteCandidates, summary };
}
