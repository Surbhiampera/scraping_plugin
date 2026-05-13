import { URL } from 'node:url';
import type { EcommerceAdapter } from './adapter';
import amazon from './adapters/amazon';
import walmart from './adapters/walmart';
import generic from './adapters/generic';

const registered: EcommerceAdapter[] = [amazon, walmart];

/** Allow other modules / plugins to add adapters at runtime. */
export function registerAdapter(adapter: EcommerceAdapter): void {
  if (!registered.find((a) => a.name === adapter.name)) registered.push(adapter);
}

export function listAdapters(): EcommerceAdapter[] {
  return [...registered];
}

export function getAdapterByName(name: string): EcommerceAdapter | null {
  if (name === 'generic') return generic;
  return registered.find((a) => a.name === name.toLowerCase()) || null;
}

export function resolveAdapter(url: string): EcommerceAdapter {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return generic;
  }
  for (const adapter of registered) {
    if (typeof adapter.matches === 'function' && adapter.matches(url)) return adapter;
    if (adapter.hostnames.some((h) => host === h || host.endsWith('.' + h))) return adapter;
  }
  return generic;
}
