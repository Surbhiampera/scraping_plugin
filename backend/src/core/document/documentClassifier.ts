import axios from 'axios';
import { classifyIndustry, IndustryClassification } from '../taxonomy/industryTaxonomy';
import { ParsedDocument } from './documentParser';
import { ScrapingConfig } from '../../models/common';
import { loadPluginByDomain } from '../plugin';

// ─── Entity extraction types ───

export type ExtractedEntities = {
  brands: string[];
  urls: string[];
  domains: string[];
  categories: string[];
  emails: string[];
  productCodes: string[];
};

export type WebsiteCandidate = {
  url: string;
  domain: string;
  score: number;
  reasons: string[];
  hasPlugin: boolean;
  hasConfig: boolean;
};

export type DocumentAnalysisResult = {
  classification: IndustryClassification;
  entities: ExtractedEntities;
  websiteCandidates: WebsiteCandidate[];
  summary: string;
};

// ─── Regex patterns ───

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const URL_RE = /https?:\/\/[^\s<>"')\]},]+/gi;
const DOMAIN_RE = /(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|org|net|io|co|in|uk|de|fr|edu|gov|mil|us|ca|au|jp)(?:\.[a-z]{2})?)/gi;
const SKU_RE = /\b(?:sku|model|part\s*(?:no|number|#)|item\s*(?:no|number|#)|upc|ean|isbn|asin)\s*[:#]?\s*([A-Z0-9][A-Z0-9._-]{3,20})\b/gi;

// Patterns that flag the surrounding token as a brand name
const BRAND_LABEL_PATTERNS: RegExp[] = [
  /\b(?:brand|manufacturer|maker|company|vendor|supplier|seller|retailer|merchant|publisher|developer|owner|by)\s*[:\-]?\s*([A-Z][A-Za-z0-9&'.\-]{1,30}(?:\s+[A-Z][A-Za-z0-9&'.\-]{1,30}){0,3})/g,
  /\b(?:from|made by|created by|produced by|powered by|sold by|distributed by|owned by)\s+([A-Z][A-Za-z0-9&'.\-]{1,30}(?:\s+[A-Z][A-Za-z0-9&'.\-]{1,30}){0,3})/g,
  /([A-Z][A-Za-z0-9&'.\-]{1,30}(?:\s+[A-Z][A-Za-z0-9&'.\-]{1,30}){0,2})\s*(?:®|™|©)/g,
  /(?:©|copyright)\s*(?:\d{4})?\s*([A-Z][A-Za-z0-9&'.\-]{1,30}(?:\s+[A-Z][A-Za-z0-9&'.\-]{1,30}){0,3})/gi,
];

// Known brand dictionaries (expanded)
const BRAND_HINTS: Record<string, string[]> = {
  automotive: ['toyota', 'honda', 'ford', 'bmw', 'mercedes', 'mercedes-benz', 'audi', 'hyundai', 'kia', 'tesla', 'chevrolet', 'nissan', 'volkswagen', 'mazda', 'subaru', 'lexus', 'porsche', 'ferrari', 'lamborghini', 'harley-davidson', 'yamaha', 'kawasaki', 'ducati', 'suzuki', 'hero', 'bajaj', 'royal enfield', 'tata', 'mahindra', 'maruti', 'jeep', 'volvo', 'jaguar', 'land rover', 'mini', 'fiat', 'renault', 'peugeot', 'citroen', 'skoda'],
  electronics: ['apple', 'samsung', 'sony', 'lg', 'panasonic', 'philips', 'bosch', 'siemens', 'intel', 'amd', 'nvidia', 'asus', 'dell', 'hp', 'lenovo', 'acer', 'msi', 'logitech', 'corsair', 'razer', 'jbl', 'bose', 'sennheiser', 'dyson', 'whirlpool', 'haier', 'godrej', 'voltas', 'daikin', 'havells', 'crompton', 'xiaomi', 'oneplus', 'oppo', 'vivo', 'realme', 'huawei', 'motorola', 'nokia', 'google', 'microsoft', 'amazon', 'roku', 'gopro', 'canon', 'nikon', 'fujifilm', 'epson', 'brother', 'tcl', 'hisense', 'sharp', 'toshiba'],
  fashion: ['nike', 'adidas', 'puma', 'reebok', "levi's", 'levis', 'zara', 'h&m', 'uniqlo', 'gucci', 'prada', 'louis vuitton', 'versace', 'armani', 'ralph lauren', 'tommy hilfiger', 'calvin klein', 'gap', 'old navy', 'forever 21', 'mango', 'gucci', 'chanel', 'hermes', 'burberry', 'fendi', 'dior', 'balenciaga', 'lacoste', 'fossil', 'guess', 'diesel', 'nautica', 'wrangler', 'lee', 'allen solly', 'arrow', 'peter england', 'fabindia', 'biba', 'w', 'pantaloons', 'westside'],
  beauty: ["l'oreal", 'loreal', 'maybelline', 'mac', 'lakme', 'nivea', 'dove', 'garnier', 'neutrogena', 'clinique', 'estee lauder', 'olay', "pond's", 'ponds', 'the body shop', 'bath & body works', 'colgate', 'oral-b', 'gillette', 'sephora', 'mamaearth', 'plum', 'wow', 'biotique', 'himalaya', 'forest essentials', 'kama ayurveda', 'sugar', 'nykaa', 'mac cosmetics'],
  food: ['nestle', 'unilever', 'pepsico', 'coca-cola', 'kellogg', 'kraft', 'heinz', 'mondelez', 'cadbury', 'amul', 'britannia', 'parle', 'itc', 'haldiram', 'mcdonald', "mcdonald's", 'domino', "domino's", 'pizza hut', 'starbucks', 'dunkin', 'kfc', 'subway', 'burger king', 'taco bell', 'chipotle', 'wendys', 'panera', 'baskin robbins', 'kellogg\'s'],
  healthcare: ['pfizer', 'johnson & johnson', 'novartis', 'roche', 'abbvie', 'merck', 'bayer', 'glaxosmithkline', 'astrazeneca', 'cipla', 'sun pharma', 'dr. reddy', 'lupin', 'apollo', 'fortis', 'medanta', 'biocon', 'aurobindo', 'torrent pharma', 'zydus', 'glenmark'],
  jewelry: ['tiffany', 'cartier', 'swarovski', 'pandora', 'tanishq', 'kalyan', 'malabar', 'joyalukkas', 'blue nile', 'de beers', 'bulgari', 'chopard', 'graff', 'harry winston', 'mikimoto', 'pc jeweller', 'caratlane', 'bluestone'],
  furniture: ['ikea', 'ashley', 'wayfair', 'pottery barn', 'crate & barrel', 'west elm', 'restoration hardware', 'urban ladder', 'pepperfry', 'fabindia', 'godrej interio', 'home centre', 'nilkamal', 'durian'],
  retail: ['walmart', 'target', 'costco', 'kroger', 'tesco', 'aldi', 'lidl', 'reliance', 'big bazaar', 'dmart', 'more', 'spencer', 'flipkart', 'myntra', 'ajio', 'meesho', 'snapdeal', 'paytm mall', 'shopclues', 'firstcry', 'pepperfry', 'lenskart', 'nykaa', 'tata cliq', 'jiomart'],
  sports: ['decathlon', 'nike', 'adidas', 'puma', 'reebok', 'under armour', 'asics', 'new balance', 'fila', 'columbia', 'north face', 'patagonia', 'wilson', 'spalding', 'sg', 'mrf', 'kookaburra', 'gunn & moore'],
};

// Category patterns (label-value extraction)
const CATEGORY_PATTERNS = [
  /(?:category|department|section|type|class)\s*[:#]\s*([A-Za-z][A-Za-z\s&,/]{2,50})/gi,
  /(?:industry|sector|vertical|domain|segment)\s*[:#]\s*([A-Za-z][A-Za-z\s&,/]{2,50})/gi,
];

// Stop words to never treat as brand candidates
const STOP_WORDS = new Set([
  'the', 'this', 'that', 'these', 'those', 'with', 'from', 'about', 'have', 'will', 'would', 'could',
  'should', 'also', 'each', 'every', 'some', 'most', 'more', 'after', 'before', 'between', 'under',
  'over', 'into', 'through', 'during', 'without', 'within', 'along', 'upon', 'since', 'until',
  'among', 'across', 'behind', 'beyond', 'above', 'below', 'near', 'next', 'last', 'first', 'only',
  'just', 'very', 'much', 'many', 'both', 'such', 'like', 'even', 'still', 'already', 'and', 'or',
  'but', 'not', 'all', 'any', 'are', 'was', 'were', 'been', 'being', 'has', 'had', 'does', 'did',
  'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'page', 'figure', 'table', 'chapter', 'section', 'volume', 'edition', 'issue',
  'note', 'notes', 'reference', 'references', 'introduction', 'summary', 'conclusion',
  'description', 'details', 'product', 'products', 'item', 'items', 'name', 'price',
  'invoice', 'receipt', 'order', 'date', 'total', 'subtotal', 'tax', 'amount', 'qty', 'quantity',
  'usa', 'india', 'china', 'japan', 'germany', 'france', 'uk', 'london', 'new york', 'mumbai',
  'paris', 'tokyo', 'beijing', 'delhi', 'bangalore', 'chennai', 'kolkata', 'pune', 'hyderabad',
]);

const TLD_TRIES = ['com', 'in', 'co', 'io', 'org', 'net', 'co.in', 'co.uk', 'us', 'shop', 'store'];

// ─── Helper: word-boundary brand matching ───

function matchesBrand(text: string, brand: string): boolean {
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, 'i');
  return re.test(text);
}

function brandMatchCount(text: string, brand: string): number {
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, 'gi');
  return (text.match(re) || []).length;
}

function brandToSlug(brand: string): string {
  return brand
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/['']/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .replace(/^-+|-+$/g, '');
}

function brandToDashed(brand: string): string {
  return brand
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/['']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ─── Entity extraction ───

function extractBrandsFromContext(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const re of BRAND_LABEL_PATTERNS) {
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
      const candidate = (m[1] || '').trim();
      if (!candidate) continue;
      const lower = candidate.toLowerCase();
      // Filter stop words and pure numerics
      if (STOP_WORDS.has(lower)) continue;
      if (/^\d+$/.test(candidate)) continue;
      if (candidate.length < 2 || candidate.length > 60) continue;
      // Filter common english phrases (all words must look like proper nouns)
      const words = candidate.split(/\s+/);
      if (words.some((w) => STOP_WORDS.has(w.toLowerCase()))) continue;
      found.set(candidate, (found.get(candidate) || 0) + 2);
    }
  }
  return found;
}

function extractProperNounPhrases(text: string): Map<string, number> {
  // Collect frequent capitalized phrases as candidate brand/company names.
  const nameRe = /\b([A-Z][A-Za-z0-9'’&\-]{1,30}(?:\s+[A-Z][A-Za-z0-9'’&\-]{1,30}){0,2})\b/g;
  const counts = new Map<string, number>();
  let m: RegExpExecArray | null;
  while ((m = nameRe.exec(text)) !== null) {
    const phrase = m[1].trim();
    if (phrase.length < 3 || phrase.length > 60) continue;
    const lower = phrase.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;
    if (phrase.split(/\s+/).every((w) => STOP_WORDS.has(w.toLowerCase()))) continue;
    counts.set(phrase, (counts.get(phrase) || 0) + 1);
  }
  return counts;
}

function extractEntities(doc: ParsedDocument): ExtractedEntities {
  const text = doc.text;
  const lowerText = text.toLowerCase();

  // URLs
  const urls = [...new Set(doc.urls)];

  // Domains (from URLs + emails)
  const domains: string[] = [];
  for (const url of urls) {
    try {
      const domain = new URL(url).hostname.replace(/^www\./, '');
      if (!domains.includes(domain)) domains.push(domain);
    } catch { /* skip */ }
  }

  // Emails
  const emailMatches = text.match(EMAIL_RE) || [];
  const emails = [...new Set(emailMatches)];
  for (const email of emails) {
    const domain = email.split('@')[1];
    if (domain && !domains.includes(domain) && !/gmail|yahoo|hotmail|outlook|icloud|protonmail|aol|mail\.com/i.test(domain)) {
      domains.push(domain);
    }
  }

  // Bare domains
  const domainMatches = text.match(DOMAIN_RE) || [];
  for (const d of domainMatches) {
    const clean = d.replace(/^www\./, '').toLowerCase();
    if (!domains.includes(clean)) domains.push(clean);
  }

  // ─── BRAND DETECTION (multi-strategy) ───
  const brandScores = new Map<string, number>();

  // 1. Dictionary match with word boundary
  for (const [, brandList] of Object.entries(BRAND_HINTS)) {
    for (const brand of brandList) {
      const count = brandMatchCount(text, brand);
      if (count > 0) {
        brandScores.set(brand, (brandScores.get(brand) || 0) + 5 + count);
      }
    }
  }

  // 2. Context-flagged names ("Brand: X", "by X", "X®", etc.)
  for (const [name, weight] of extractBrandsFromContext(text)) {
    const key = name.toLowerCase();
    brandScores.set(key, (brandScores.get(key) || 0) + weight);
  }

  // 3. Brand from filename
  const fileBase = (doc.filename || '').replace(/\.[^.]+$/, '').replace(/[_\-\s]+/g, ' ').trim();
  if (fileBase && /^[A-Za-z]/.test(fileBase) && fileBase.length >= 3 && fileBase.length <= 40) {
    const fileLower = fileBase.toLowerCase();
    if (!STOP_WORDS.has(fileLower) && !/^(invoice|receipt|order|document|file|scan|copy|untitled|new|temp)\b/i.test(fileBase)) {
      brandScores.set(fileLower, (brandScores.get(fileLower) || 0) + 3);
    }
  }

  // 4. Frequent proper-noun phrases (likely brand if appears 2+ times)
  const properNouns = extractProperNounPhrases(text);
  for (const [phrase, count] of properNouns) {
    if (count >= 2) {
      const key = phrase.toLowerCase();
      brandScores.set(key, (brandScores.get(key) || 0) + count);
    }
  }

  // Pick top brands by score (max 8)
  const brands = Array.from(brandScores.entries())
    .filter(([b]) => b.length >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([b]) => b);

  // Categories
  const categories: string[] = [];
  for (const re of CATEGORY_PATTERNS) {
    let match;
    re.lastIndex = 0;
    while ((match = re.exec(text)) !== null) {
      const cat = match[1].trim();
      if (cat && !categories.includes(cat)) categories.push(cat);
    }
  }

  // Product codes / SKUs
  const productCodes: string[] = [];
  let skuMatch;
  SKU_RE.lastIndex = 0;
  while ((skuMatch = SKU_RE.exec(text)) !== null) {
    const code = skuMatch[1].trim();
    if (code && !productCodes.includes(code)) productCodes.push(code);
  }

  return { brands, urls, domains, categories, emails, productCodes };
}

// ─── Direct domain probing ───
//
// For a brand name, build candidate URLs by guessing common domain patterns and
// quickly verify which ones actually serve content.

function buildDomainCandidates(brand: string): string[] {
  const slug = brandToSlug(brand);
  const dashed = brandToDashed(brand);
  if (!slug || slug.length < 2) return [];
  const out = new Set<string>();
  for (const tld of TLD_TRIES) {
    out.add(`${slug}.${tld}`);
    if (dashed && dashed !== slug) out.add(`${dashed}.${tld}`);
  }
  return Array.from(out);
}

async function probeDomain(domain: string): Promise<{ ok: boolean; finalUrl?: string }> {
  const url = `https://${domain}`;
  try {
    const res = await axios.get(url, {
      timeout: 6000,
      maxRedirects: 5,
      validateStatus: () => true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (res.status >= 200 && res.status < 400) {
      const finalUrl = (res.request?.res?.responseUrl as string) || url;
      return { ok: true, finalUrl };
    }
  } catch { /* timeout / DNS / refused */ }
  return { ok: false };
}

async function resolveBrandViaDomainGuess(brand: string): Promise<{ url: string; domain: string } | null> {
  const candidates = buildDomainCandidates(brand);
  for (const c of candidates) {
    const result = await probeDomain(c);
    if (result.ok && result.finalUrl) {
      try {
        const u = new URL(result.finalUrl);
        return { url: `${u.protocol}//${u.hostname}`, domain: u.hostname.replace(/^www\./, '') };
      } catch { /* continue */ }
    }
  }
  return null;
}

// ─── DuckDuckGo search (more reliable than Google scraping) ───

const SEARCH_SKIP_DOMAINS = new Set([
  'google.com', 'youtube.com', 'wikipedia.org', 'facebook.com', 'twitter.com', 'x.com',
  'instagram.com', 'linkedin.com', 'reddit.com', 'pinterest.com', 'tiktok.com',
  'amazon.com', 'ebay.com', 'quora.com', 'yelp.com', 'bbb.org', 'yellowpages.com',
  'bing.com', 'duckduckgo.com', 'yahoo.com', 'ask.com', 'aol.com', 'baidu.com',
  'medium.com', 'crunchbase.com', 'glassdoor.com', 'indeed.com', 'bloomberg.com',
]);

type SearchResult = { url: string; domain: string };

async function duckDuckGoInstantAnswer(query: string): Promise<SearchResult | null> {
  try {
    const { data } = await axios.get('https://api.duckduckgo.com/', {
      params: { q: query, format: 'json', no_html: 1, skip_disambig: 1 },
      timeout: 6000,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    const candidate = data?.AbstractURL || data?.Results?.[0]?.FirstURL;
    if (candidate && typeof candidate === 'string') {
      try {
        const u = new URL(candidate);
        const domain = u.hostname.replace(/^www\./, '');
        if (!SEARCH_SKIP_DOMAINS.has(domain)) return { url: u.origin, domain };
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return null;
}

async function duckDuckGoHtmlSearch(query: string): Promise<SearchResult | null> {
  try {
    const { data: html } = await axios.get('https://html.duckduckgo.com/html/', {
      params: { q: query },
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const linkRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(html)) !== null) {
      let raw = m[1];
      // DuckDuckGo redirect URLs look like: /l/?uddg=https%3A%2F%2Fexample.com
      const uddg = raw.match(/[?&]uddg=([^&]+)/);
      if (uddg) raw = decodeURIComponent(uddg[1]);
      try {
        const u = new URL(raw);
        const domain = u.hostname.replace(/^www\./, '');
        if (!SEARCH_SKIP_DOMAINS.has(domain) && !domain.startsWith('duckduckgo')) {
          return { url: u.origin, domain };
        }
      } catch { /* skip */ }
    }
  } catch { /* ignore */ }
  return null;
}

async function googleSearch(query: string): Promise<SearchResult | null> {
  try {
    const { data: html } = await axios.get('https://www.google.com/search', {
      params: { q: query, num: 5 },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: 8000,
    });
    const linkRe = /href="\/url\?q=(https?:\/\/[^&"]+)/g;
    let match: RegExpExecArray | null;
    while ((match = linkRe.exec(html)) !== null) {
      const url = decodeURIComponent(match[1]);
      try {
        const parsed = new URL(url);
        const domain = parsed.hostname.replace(/^www\./, '');
        if (!SEARCH_SKIP_DOMAINS.has(domain) && !domain.includes('google')) {
          return { url: parsed.origin, domain };
        }
      } catch { continue; }
    }
  } catch { /* ignore */ }
  return null;
}

async function searchOfficialSite(brand: string, industryType: string): Promise<SearchResult | null> {
  const ctx = industryType !== 'general' ? industryType : '';
  const query = `${brand} official website ${ctx}`.trim();
  // Run providers in order of reliability
  const providers: Array<() => Promise<SearchResult | null>> = [
    () => duckDuckGoInstantAnswer(brand),
    () => duckDuckGoHtmlSearch(query),
    () => googleSearch(query),
  ];
  for (const p of providers) {
    const r = await p();
    if (r) return r;
  }
  return null;
}

// ─── Resolve brand → URL (parallel: domain guess + search) ───

async function resolveBrandToUrl(
  brand: string,
  industryType: string,
): Promise<{ source: 'domain-guess' | 'web-search'; url: string; domain: string } | null> {
  // Race: domain guess and web search in parallel; first non-null wins
  const guessP = resolveBrandViaDomainGuess(brand).then((r) => (r ? { source: 'domain-guess' as const, ...r } : null));
  const searchP = searchOfficialSite(brand, industryType).then((r) => (r ? { source: 'web-search' as const, ...r } : null));
  const [guess, search] = await Promise.all([guessP, searchP]);
  // Prefer domain-guess if its domain contains the brand slug (high confidence)
  if (guess) {
    const slug = brandToSlug(brand);
    if (slug && guess.domain.includes(slug)) return guess;
  }
  return search || guess;
}

// ─── Website candidate scoring ───

async function scoreWebsiteCandidates(
  entities: ExtractedEntities,
  classification: IndustryClassification,
  doc: ParsedDocument,
): Promise<WebsiteCandidate[]> {
  const candidates: WebsiteCandidate[] = [];
  const seenDomains = new Set<string>();

  // 1. Score explicit URLs
  for (const url of entities.urls) {
    let domain: string;
    try {
      domain = new URL(url).hostname.replace(/^www\./, '');
    } catch { continue; }
    if (seenDomains.has(domain)) continue;
    seenDomains.add(domain);

    let score = 5;
    const reasons: string[] = ['explicit-url'];

    const domainCount = entities.urls.filter((u) => {
      try { return new URL(u).hostname.replace(/^www\./, '') === domain; } catch { return false; }
    }).length;
    if (domainCount > 2) { score += 2; reasons.push(`mentioned-${domainCount}x`); }

    let hasPlugin = false;
    try {
      const plugin = await loadPluginByDomain(domain);
      hasPlugin = plugin !== null;
      if (hasPlugin) { score += 3; reasons.push('has-plugin'); }
    } catch {}

    let hasConfig = false;
    try {
      const config = await ScrapingConfig.findOne({ website: domain });
      hasConfig = config !== null;
      if (hasConfig) { score += 2; reasons.push('has-config'); }
    } catch {}

    candidates.push({ url, domain, score, reasons, hasPlugin, hasConfig });
  }

  // 2. Score domains from emails
  for (const domain of entities.domains) {
    if (seenDomains.has(domain)) continue;
    seenDomains.add(domain);

    let score = 2;
    const reasons: string[] = ['domain-from-email-or-text'];

    let hasPlugin = false;
    try {
      const plugin = await loadPluginByDomain(domain);
      hasPlugin = plugin !== null;
      if (hasPlugin) { score += 3; reasons.push('has-plugin'); }
    } catch {}

    let hasConfig = false;
    try {
      const config = await ScrapingConfig.findOne({ website: domain });
      hasConfig = config !== null;
      if (hasConfig) { score += 2; reasons.push('has-config'); }
    } catch {}

    candidates.push({ url: `https://${domain}`, domain, score, reasons, hasPlugin, hasConfig });
  }

  // 3. Resolve EVERY detected brand to a URL (domain-guess + web search)
  const brandsToResolve = entities.brands
    .filter((b) => !entities.urls.some((u) => u.toLowerCase().includes(brandToSlug(b))))
    .slice(0, 6);

  if (brandsToResolve.length > 0) {
    const resolved = await Promise.all(
      brandsToResolve.map(async (brand) => {
        const r = await resolveBrandToUrl(brand, classification.industryType);
        return { brand, result: r };
      }),
    );

    for (const { brand, result } of resolved) {
      if (!result) continue;
      if (seenDomains.has(result.domain)) {
        // boost existing candidate's score
        const existing = candidates.find((c) => c.domain === result.domain);
        if (existing) {
          existing.score += 3;
          if (!existing.reasons.includes(`brand:${brand}`)) existing.reasons.push(`brand:${brand}`);
        }
        continue;
      }
      seenDomains.add(result.domain);

      let score = result.source === 'domain-guess' ? 8 : 6;
      const reasons: string[] = [result.source, `brand:${brand}`];

      let hasPlugin = false;
      try {
        const plugin = await loadPluginByDomain(result.domain);
        hasPlugin = plugin !== null;
        if (hasPlugin) { score += 3; reasons.push('has-plugin'); }
      } catch {}

      let hasConfig = false;
      try {
        const config = await ScrapingConfig.findOne({ website: result.domain });
        hasConfig = config !== null;
        if (hasConfig) { score += 2; reasons.push('has-config'); }
      } catch {}

      candidates.push({ url: result.url, domain: result.domain, score, reasons, hasPlugin, hasConfig });
    }
  }

  // 4. Last resort: prominent capitalized phrases from document text
  if (candidates.length === 0) {
    const textSnippet = (doc?.text || '').slice(0, 1500);
    const properNouns = extractProperNounPhrases(textSnippet);
    const fallbackNames = Array.from(properNouns.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([n]) => n);

    if (fallbackNames.length > 0) {
      const resolved = await Promise.all(
        fallbackNames.map(async (n) => {
          const r = await resolveBrandToUrl(n, classification.industryType);
          return { name: n, result: r };
        }),
      );

      for (const { name, result } of resolved) {
        if (!result) continue;
        if (seenDomains.has(result.domain)) continue;
        seenDomains.add(result.domain);
        candidates.push({
          url: result.url,
          domain: result.domain,
          score: result.source === 'domain-guess' ? 5 : 3,
          reasons: [result.source, `doc-context:${name}`],
          hasPlugin: false,
          hasConfig: false,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

// ─── Summary generation ───

function generateSummary(
  doc: ParsedDocument,
  classification: IndustryClassification,
  entities: ExtractedEntities,
): string {
  const parts: string[] = [];
  parts.push(`Document: ${doc.filename} (${doc.type})`);
  parts.push(`Industry: ${classification.industryType} (${Math.round(classification.confidence * 100)}% confidence)`);

  if (entities.brands.length) parts.push(`Brands: ${entities.brands.slice(0, 5).join(', ')}`);
  if (entities.urls.length) parts.push(`URLs found: ${entities.urls.length}`);
  if (entities.domains.length) parts.push(`Domains: ${entities.domains.slice(0, 5).join(', ')}`);
  if (entities.categories.length) parts.push(`Categories: ${entities.categories.slice(0, 3).join(', ')}`);
  if (entities.productCodes.length) parts.push(`Product codes: ${entities.productCodes.slice(0, 5).join(', ')}`);

  return parts.join(' | ');
}

// ─── MASTER: Analyze a parsed document ───

export async function analyzeDocument(doc: ParsedDocument): Promise<DocumentAnalysisResult> {
  const entities = extractEntities(doc);
  const classification = classifyIndustry(doc.text, doc.urls[0] || '', undefined);
  const websiteCandidates = await scoreWebsiteCandidates(entities, classification, doc);
  const summary = generateSummary(doc, classification, entities);
  return { classification, entities, websiteCandidates, summary };
}
