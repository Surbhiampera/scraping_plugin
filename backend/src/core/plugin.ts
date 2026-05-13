import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type PluginConfig = {
  selectors: Record<string, string>;
  pagination?: { nextSelector?: string; maxPages?: number };
  transforms?: Record<string, string>;
  validations?: Record<string, string>;
};

export interface PluginScraper {
  name: string;
  domain: string;
  config: PluginConfig;
  run: (args: { url: string; page: import('playwright').Page }) => Promise<any[]>;
}

export async function loadPluginByDomain(domain: string): Promise<PluginScraper | null> {
  const base = path.join(process.cwd(), 'src', 'plugins', domain);
  const tsFile = path.join(base, 'scraper.ts');
  const jsFile = path.join(base, 'scraper.js');
  let file: string | null = null;
  if (fs.existsSync(tsFile)) file = tsFile;
  else if (fs.existsSync(jsFile)) file = jsFile;
  if (!file) return null;
  const mod = await import(pathToFileURL(file).href);
  return (mod.default || mod) as PluginScraper;
}

export type PluginInfo = {
  domain: string;
  name: string;
  selectors: Record<string, string>;
};

export async function listAvailablePlugins(): Promise<PluginInfo[]> {
  const base = path.join(process.cwd(), 'src', 'plugins');
  if (!fs.existsSync(base)) return [];
  const dirs = fs.readdirSync(base).filter((d) =>
    fs.existsSync(path.join(base, d, 'scraper.ts')) || fs.existsSync(path.join(base, d, 'scraper.js'))
  );
  const results: PluginInfo[] = [];
  for (const domain of dirs) {
    try {
      const plugin = await loadPluginByDomain(domain);
      if (plugin) {
        results.push({
          domain: plugin.domain,
          name: plugin.name,
          selectors: plugin.config?.selectors || {},
        });
      }
    } catch {
      results.push({ domain, name: domain, selectors: {} });
    }
  }
  return results;
}
