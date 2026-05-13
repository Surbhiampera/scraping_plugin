import { ScraperEngine, stealthRetryNavigation } from "./src/core/scraper";
import { waitForDynamicContent } from "./src/core/robustExtract";

(async () => {
  const url = "https://www.hp.com/in-en/shop/hp-laptops";
  const engine = new ScraperEngine();
  try {
    await engine.init();
    const { page } = await stealthRetryNavigation(engine, url);
    await waitForDynamicContent(page, { scrolls: 3 }).catch(() => {});

    // Check what smartEcomSel picks
    const sel = await page.evaluate(() => {
      const candidates = [
        'li[class*="product"]',
        '.product-card', '[class*="product-card"]',
        '.product-item-info', '[class*="product-item-info"]',
        '.product-tile', '[class*="product-tile"]',
        '.product-grid-item', '[class*="product-grid-item"]',
        '[data-product]',
      ];
      for (const sel of candidates) {
        const els = document.querySelectorAll(sel);
        if (els.length < 3) continue;
        let valid = 0;
        const sample = Array.from(els).slice(0, Math.min(10, els.length));
        for (const el of sample) {
          const hasImg = !!el.querySelector('img');
          const text = (el.textContent || '').trim();
          if (hasImg && text.length > 20) valid++;
        }
        if (valid >= sample.length * 0.5) return { sel, count: els.length, valid };
      }
      return null;
    });
    console.log("Smart ecom selector:", sel);

    // Check data attributes on first product-item-info
    const info = await page.$eval('.product-item-info', (el: any) => ({
      dataCategory: el.getAttribute('data-category'),
      dataProduct: el.getAttribute('data-product'),
      dataContainer: el.getAttribute('data-container'),
      tag: el.tagName,
      classes: el.className,
    }));
    console.log("product-item-info attrs:", info);

    // Check what li.product has
    const liInfo = await page.$eval('li.product-item', (el: any) => ({
      dataCategory: el.getAttribute('data-category'),
      dataProduct: el.getAttribute('data-product'),
      tag: el.tagName,
      classes: el.className?.slice(0, 80),
      hasProductItemInfo: !!el.querySelector('.product-item-info'),
      productItemInfoData: el.querySelector('.product-item-info')?.getAttribute('data-product') || '',
      productItemInfoCat: el.querySelector('.product-item-info')?.getAttribute('data-category') || '',
    }));
    console.log("li.product-item attrs:", liInfo);

  } catch (err: any) {
    console.error("ERROR:", err.message);
  } finally {
    await engine.close();
  }
})();
