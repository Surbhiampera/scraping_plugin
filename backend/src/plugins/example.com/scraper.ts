import type { PluginScraper } from '../../core/plugin';

const scraper: PluginScraper = {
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

export default scraper;
