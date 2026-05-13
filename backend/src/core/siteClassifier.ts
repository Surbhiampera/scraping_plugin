import { classifyIndustry, IndustryType } from './taxonomy/industryTaxonomy';
export type { IndustryType };

export type SiteType = 'ecommerce' | 'content' | 'docs' | 'directory' | 'company' | 'mixed';
export type PageType = 'product' | 'article' | 'listing' | 'unknown';

export type Classification = {
  siteType: SiteType;
  pageType: PageType;
  industryType: IndustryType;
  confidence: number;
  industryConfidence: number;
  signals: string[];
  industrySignals: string[];
};

export type DomCues = {
  priceCount: number;
  addToCartCount: number;
  cardRepeatCount: number;
  paragraphCount: number;
  codeBlockCount: number;
  sideNavExists: boolean;
  formCount: number;
};

type Scores = Record<SiteType, number>;

function extractSchemaTypes(schema: any): Set<string> {
  const types: string[] = [];
  for (const j of schema?.jsonld || []) {
    const t = (j && (j['@type'] || j['@graph']?.map?.((g: any) => g['@type']))) || null;
    if (Array.isArray(t)) types.push(...t.map((x: any) => String(x)));
    else if (t) types.push(String(t));
  }
  for (const m of schema?.microdata || []) {
    if (m?.type) types.push(String(m.type));
  }
  return new Set(types.map((x) => x.toLowerCase()));
}

function matchUrlPatterns(url: string, patterns: string[]): boolean {
  const path = url.toLowerCase();
  return patterns.some((p) => path.includes(p));
}

export function classifySite(
  meta: any,
  schema: any,
  techStack: string[],
  url: string,
  domCues: DomCues,
): Classification {
  const scores: Scores = { ecommerce: 0, content: 0, docs: 0, directory: 0, company: 0, mixed: 0 };
  const signals: string[] = [];

  const schemaTypes = extractSchemaTypes(schema);
  const techLower = techStack.map((t) => t.toLowerCase());
  const ogType = (schema?.og?.['og:type'] || meta?.ogType || '').toLowerCase();

  // --- Ecommerce signals ---
  const ecomSchemaTypes = ['product', 'offer', 'itemlist'];
  for (const t of ecomSchemaTypes) {

    if (schemaTypes.has(t)) {
      scores.ecommerce += 2;
      signals.push(`schema:${t}`);
    }
  }


  if (techLower.some((t) => t.includes('shopify') || t.includes('woocommerce'))) {
    scores.ecommerce += 2;
    signals.push('tech:ecommerce-platform');
  }


  if (matchUrlPatterns(url, ['/product', '/shop', '/collections', '/category', '/cart'])) {
    scores.ecommerce += 1;
    signals.push('url:ecommerce-pattern');
  }


  if (domCues.priceCount > 0) {
    scores.ecommerce += 1;
    signals.push(`dom:price-elements(${domCues.priceCount})`);
  }


  if (domCues.addToCartCount > 0) {
    scores.ecommerce += 2;
    signals.push(`dom:add-to-cart(${domCues.addToCartCount})`);
  }


  if (domCues.cardRepeatCount > 12) {
    scores.ecommerce += 1;
    signals.push(`dom:high-card-repeat(${domCues.cardRepeatCount})`);
  }

  // --- Content signals ---
  const contentSchemaTypes = ['article', 'newsarticle', 'blogposting'];
  for (const t of contentSchemaTypes) {

    if (schemaTypes.has(t)) {
      scores.content += 2;
      signals.push(`schema:${t}`);
    }
  }


  if (ogType === 'article') {
    scores.content += 1;
    signals.push('og:type=article');
  }


  if (techLower.some((t) => t.includes('wordpress'))) {
    scores.content += 1;
    signals.push('tech:wordpress');
  }


  if (matchUrlPatterns(url, ['/blog', '/news', '/article', '/post'])) {
    scores.content += 1;
    signals.push('url:content-pattern');
  }


  if (domCues.paragraphCount > 5) {
    scores.content += 1;
    signals.push(`dom:high-paragraph-density(${domCues.paragraphCount})`);
  }

  // --- Docs signals ---

  if (matchUrlPatterns(url, ['/docs', '/guide', '/reference', '/kb', '/api', '/documentation'])) {
    scores.docs += 2;
    signals.push('url:docs-pattern');
  }


  if (domCues.codeBlockCount > 0) {
    scores.docs += 1;
    signals.push(`dom:code-blocks(${domCues.codeBlockCount})`);
  }


  if (domCues.sideNavExists) {
    scores.docs += 1;
    signals.push('dom:side-nav');
  }

  // --- Directory signals ---

  if (schemaTypes.has('itemlist')) {
    scores.directory += 1;
    signals.push('schema:itemlist(directory)');
  }


  if (matchUrlPatterns(url, ['/directory', '/listing', '/catalog'])) {
    scores.directory += 2;
    signals.push('url:directory-pattern');
  }


  if (domCues.cardRepeatCount > 8) {
    scores.directory += 1;
    signals.push(`dom:many-cards(${domCues.cardRepeatCount})`);
  }

  // --- Company signals ---
  const companySchemaTypes = ['organization', 'localbusiness'];
  for (const t of companySchemaTypes) {

    if (schemaTypes.has(t)) {
      scores.company += 2;
      signals.push(`schema:${t}`);
    }
  }


  if (matchUrlPatterns(url, ['/about', '/team', '/services', '/contact'])) {
    scores.company += 1;
    signals.push('url:company-pattern');
  }


  if (domCues.formCount > 0) {
    scores.company += 1;
    signals.push(`dom:forms(${domCues.formCount})`);
  }

  // --- Cross-signal boosters (amplify confidence when multiple categories agree) ---
  // If we have both schema AND DOM signals for ecommerce, boost
  if (scores.ecommerce >= 2 && domCues.priceCount > 0 && domCues.addToCartCount > 0) {
    scores.ecommerce += 2;
    signals.push('cross:schema+dom-ecommerce');
  }

  // URL + DOM agreement for content sites
  if (scores.content >= 1 && domCues.paragraphCount > 10) {
    scores.content += 1;
    signals.push('cross:url+dom-content');
  }

  // Strong homepage detection — if the URL is just the root or has no deep path
  const urlPath = url.replace(/^https?:\/\/[^/]+/, '').replace(/\/$/, '');
  if (!urlPath || urlPath === '' || urlPath === '/') {
    // Homepage — boost company/mixed signals
    if (scores.company >= 1) {
      scores.company += 1;
      signals.push('url:homepage-company');
    }
    // Homepages with product listings are likely ecommerce
    if (domCues.cardRepeatCount > 5 && domCues.priceCount > 0) {
      scores.ecommerce += 2;
      signals.push('cross:homepage-product-listing');
    }
  }

  // OG metadata as signal — og:type gives us more confidence
  if (ogType === 'product' || ogType === 'product.item') {
    scores.ecommerce += 2;
    signals.push('og:type=product');
  }
  if (ogType === 'website' && scores.company >= 1) {
    scores.company += 1;
    signals.push('og:type=website');
  }

  // Title/description keyword signals
  const titleLower = (meta?.title || '').toLowerCase();
  const descLower = (meta?.description || '').toLowerCase();
  const textBlob = titleLower + ' ' + descLower;
  if (/shop|store|buy|price|sale|discount|deal/i.test(textBlob) && scores.ecommerce >= 1) {
    scores.ecommerce += 1;
    signals.push('text:ecommerce-keywords');
  }
  if (/blog|news|magazine|journal|editorial/i.test(textBlob) && scores.content >= 1) {
    scores.content += 1;
    signals.push('text:content-keywords');
  }
  if (/documentation|api reference|developer guide|sdk/i.test(textBlob)) {
    scores.docs += 1;
    signals.push('text:docs-keywords');
  }

  // --- Determine siteType ---
  // Calculate max possible score per type
  const maxPossible: Scores = { ecommerce: 0, content: 0, docs: 0, directory: 0, company: 0, mixed: 0 };
  maxPossible.ecommerce = 17;  // base 12, +5 from boosters
  maxPossible.content = 12;     // base 10, +2 from boosters
  maxPossible.docs = 5;         // base 4, +1 from text
  maxPossible.directory = 4;
  maxPossible.company = 8;      // base 6, +2 from boosters

  const siteTypes: SiteType[] = ['ecommerce', 'content', 'docs', 'directory', 'company'];
  let maxScore = 0;
  let bestType: SiteType = 'mixed';

  for (const st of siteTypes) {
    if (scores[st] > maxScore) {
      maxScore = scores[st];
      bestType = st;
    }
  }

  if (maxScore === 0) {
    bestType = 'mixed';
  }

  // Confidence = score relative to max possible for the winning type
  const maxPossibleForType = maxPossible[bestType] || 1;
  const confidence = bestType === 'mixed' ? 0 : Math.min(maxScore / maxPossibleForType, 1.0);

  // --- Determine pageType (mirrors guessPageType from crawler.ts) ---
  let pageType: PageType = 'unknown';
  if (schemaTypes.has('product')) {
    pageType = 'product';
  } else if (schemaTypes.has('article') || schemaTypes.has('newsarticle') || schemaTypes.has('blogposting')) {
    pageType = 'article';
  } else if (schemaTypes.has('itemlist')) {
    pageType = 'listing';
  }

  if (pageType === 'unknown' && domCues.cardRepeatCount > 8) {
    pageType = 'listing';
  }

  // Classify industry vertical
  const textForIndustry = [
    meta?.title || '',
    meta?.description || '',
    meta?.og?.['og:title'] || '',
    meta?.og?.['og:description'] || '',
    meta?.keywords || '',
    url,
  ].join(' ');
  const schemaTypeSet = schemaTypes;
  const industry = classifyIndustry(textForIndustry, url, schemaTypeSet);

  return {
    siteType: bestType,
    pageType,
    industryType: industry.industryType,
    confidence: Math.round(confidence * 100) / 100,
    industryConfidence: industry.confidence,
    signals,
    industrySignals: industry.signals,
  };
}
