"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractHierarchy = extractHierarchy;
exports.extractRelationships = extractRelationships;
async function extractBreadcrumbs(page) {
    // Try JSON-LD BreadcrumbList first
    try {
        const jsonLdBreadcrumbs = await page.$$eval('script[type="application/ld+json"]', (els) => {
            for (const el of els) {
                try {
                    const data = JSON.parse(el.textContent || '');
                    const items = Array.isArray(data) ? data : [data];
                    for (const item of items) {
                        if (item['@type'] === 'BreadcrumbList' && Array.isArray(item.itemListElement)) {
                            return item.itemListElement
                                .sort((a, b) => (a.position || 0) - (b.position || 0))
                                .map((entry) => ({
                                name: entry.name || entry.item?.name || '',
                                url: entry.item?.['@id'] || entry.item || null,
                            }));
                        }
                    }
                }
                catch {
                    // ignore parse errors
                }
            }
            return null;
        });
        if (jsonLdBreadcrumbs && jsonLdBreadcrumbs.length > 0)
            return jsonLdBreadcrumbs;
    }
    catch {
        // fall through to DOM approach
    }
    // Try DOM breadcrumb nav
    try {
        const breadcrumbs = await page.$$eval('nav[aria-label*="breadcrumb" i] li, .breadcrumb li, [class*="breadcrumb"] li', (lis) => lis.map((li) => {
            const anchor = li.querySelector('a');
            return {
                name: (anchor?.textContent || li.textContent || '').trim(),
                url: anchor?.getAttribute('href') || null,
            };
        }));
        if (breadcrumbs.length > 0)
            return breadcrumbs;
    }
    catch {
        // ignore
    }
    return [];
}
function buildHeadingTree(headings) {
    const root = [];
    const stack = [];
    for (const { level, text } of headings) {
        const node = { level, text, children: [] };
        // Pop stack until we find a parent with a lower level number
        while (stack.length > 0 && stack[stack.length - 1].level >= level) {
            stack.pop();
        }
        if (stack.length === 0) {
            root.push(node);
        }
        else {
            stack[stack.length - 1].children.push(node);
        }
        stack.push(node);
    }
    return root;
}
async function extractHeadingTree(page) {
    try {
        const headings = await page.$$eval('h1,h2,h3,h4,h5,h6', (els) => els.map((el) => ({
            level: parseInt(el.tagName.substring(1), 10),
            text: (el.textContent || '').trim(),
        })));
        return buildHeadingTree(headings);
    }
    catch {
        return [];
    }
}
async function extractSections(page) {
    try {
        return await page.$$eval('header, nav, main, article, section, aside, footer', (els) => els.map((el) => {
            const headingEl = el.querySelector('h1,h2,h3,h4,h5,h6');
            return {
                tag: el.tagName.toLowerCase(),
                heading: headingEl ? (headingEl.textContent || '').trim() : null,
                snippet: (el.textContent || '').trim().slice(0, 200),
            };
        }));
    }
    catch {
        return [];
    }
}
async function extractHierarchy(page) {
    const [breadcrumbs, headingTree, sections] = await Promise.all([
        extractBreadcrumbs(page),
        extractHeadingTree(page),
        extractSections(page),
    ]);
    return { breadcrumbs, headingTree, sections };
}
async function extractRelationships(page, pageUrl) {
    const relationships = [];
    let pageOrigin = '';
    try {
        pageOrigin = new URL(pageUrl).origin;
    }
    catch {
        return relationships;
    }
    // contains: listing items (repeated cards with links)
    try {
        const containsLinks = await page.evaluate(() => {
            const map = new Map();
            const allEls = document.querySelectorAll('body *');
            for (const n of Array.from(allEls)) {
                const key = `${n.tagName}.${Array.from(n.classList).sort().join('.')}`;
                map.set(key, (map.get(key) || 0) + 1);
            }
            const repeatedKeys = new Set(Array.from(map.entries())
                .filter(([, count]) => count >= 3)
                .map(([k]) => k));
            const links = [];
            for (const n of Array.from(allEls)) {
                const key = `${n.tagName}.${Array.from(n.classList).sort().join('.')}`;
                if (!repeatedKeys.has(key))
                    continue;
                const anchor = n.querySelector('a[href]');
                if (!anchor)
                    continue;
                const href = anchor.getAttribute('href');
                if (href) {
                    links.push({
                        href,
                        label: (anchor.textContent || '').trim().slice(0, 100),
                    });
                }
            }
            return links;
        });
        const seen = new Set();
        for (const { href, label } of containsLinks) {
            try {
                const resolved = new URL(href, pageUrl).href;
                if (new URL(resolved).origin !== pageOrigin)
                    continue;
                if (resolved === pageUrl || seen.has(resolved))
                    continue;
                seen.add(resolved);
                relationships.push({ type: 'contains', from: pageUrl, to: resolved, label: label || undefined });
            }
            catch {
                // skip malformed URLs
            }
        }
    }
    catch {
        // ignore
    }
    // breadcrumb-parent
    try {
        const breadcrumbs = await extractBreadcrumbs(page);
        const withUrls = breadcrumbs.filter((b) => b.url);
        if (withUrls.length > 0) {
            const parent = withUrls[withUrls.length - 1];
            try {
                const parentUrl = new URL(parent.url, pageUrl).href;
                if (parentUrl !== pageUrl) {
                    relationships.push({
                        type: 'breadcrumb-parent',
                        from: pageUrl,
                        to: parentUrl,
                        label: parent.name || undefined,
                    });
                }
            }
            catch {
                // skip
            }
        }
    }
    catch {
        // ignore
    }
    // pagination-next / pagination-prev
    try {
        const paginationLinks = await page.$$eval('link[rel="next"], link[rel="prev"], a[rel="next"], a[rel="prev"]', (els) => els.map((el) => ({
            rel: el.getAttribute('rel') || '',
            href: el.getAttribute('href') || '',
        })));
        for (const { rel, href } of paginationLinks) {
            if (!href)
                continue;
            try {
                const resolved = new URL(href, pageUrl).href;
                if (rel === 'next') {
                    relationships.push({ type: 'pagination-next', from: pageUrl, to: resolved });
                }
                else if (rel === 'prev') {
                    relationships.push({ type: 'pagination-prev', from: pageUrl, to: resolved });
                }
            }
            catch {
                // skip
            }
        }
    }
    catch {
        // ignore
    }
    // internal-link: from main/article content area
    try {
        const internalLinks = await page.$$eval('main a[href], article a[href]', (els) => els.map((el) => ({
            href: el.getAttribute('href') || '',
            label: (el.textContent || '').trim().slice(0, 100),
        })));
        const seen = new Set();
        let count = 0;
        for (const { href, label } of internalLinks) {
            if (count >= 50)
                break;
            try {
                const resolved = new URL(href, pageUrl).href;
                if (new URL(resolved).origin !== pageOrigin)
                    continue;
                if (resolved === pageUrl || seen.has(resolved))
                    continue;
                seen.add(resolved);
                relationships.push({ type: 'internal-link', from: pageUrl, to: resolved, label: label || undefined });
                count++;
            }
            catch {
                // skip
            }
        }
    }
    catch {
        // ignore
    }
    return relationships;
}
