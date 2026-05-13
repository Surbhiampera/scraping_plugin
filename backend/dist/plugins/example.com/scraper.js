"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const scraper = {
    name: 'Example Products',
    domain: 'example.com',
    config: {
        selectors: {
            title: 'h1',
            description: 'p',
        },
    },
    async run({ url, page }) {
        await page.goto(url || 'https://example.com', { waitUntil: 'networkidle' });
        const title = await page.title();
        const p = await page.$eval('p', (el) => el.textContent || '').catch(() => '');
        return [{ title, description: p }];
    },
};
exports.default = scraper;
