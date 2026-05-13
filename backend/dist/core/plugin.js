"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadPluginByDomain = loadPluginByDomain;
exports.listAvailablePlugins = listAvailablePlugins;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_url_1 = require("node:url");
async function loadPluginByDomain(domain) {
    const base = node_path_1.default.join(process.cwd(), 'src', 'plugins', domain);
    const tsFile = node_path_1.default.join(base, 'scraper.ts');
    const jsFile = node_path_1.default.join(base, 'scraper.js');
    let file = null;
    if (node_fs_1.default.existsSync(tsFile))
        file = tsFile;
    else if (node_fs_1.default.existsSync(jsFile))
        file = jsFile;
    if (!file)
        return null;
    const mod = await import((0, node_url_1.pathToFileURL)(file).href);
    return (mod.default || mod);
}
async function listAvailablePlugins() {
    const base = node_path_1.default.join(process.cwd(), 'src', 'plugins');
    if (!node_fs_1.default.existsSync(base))
        return [];
    const dirs = node_fs_1.default.readdirSync(base).filter((d) => node_fs_1.default.existsSync(node_path_1.default.join(base, d, 'scraper.ts')) || node_fs_1.default.existsSync(node_path_1.default.join(base, d, 'scraper.js')));
    const results = [];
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
        }
        catch {
            results.push({ domain, name: domain, selectors: {} });
        }
    }
    return results;
}
