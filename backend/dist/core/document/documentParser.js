"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDocument = parseDocument;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const pdf_parse_1 = __importDefault(require("pdf-parse"));
const XLSX = __importStar(require("xlsx"));
const URL_RE = /https?:\/\/[^\s<>"')\]},]+/gi;
const DOMAIN_RE = /(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|org|net|io|co|in|uk|de|fr|edu|gov|mil|int|us|ca|au|jp|cn|ru|br|za|mx|sg|hk|nz|se|no|dk|ch|nl|be|at|it|es|pt|pl|cz|hu|tr|kr|tw|my|ph|th|id|vn|ae|sa|il)(?:\.[a-z]{2})?)/gi;
function extractUrls(text) {
    const urls = new Set();
    // Full URLs
    const fullUrlMatches = text.match(URL_RE) || [];
    for (const u of fullUrlMatches) {
        // Clean trailing punctuation
        const cleaned = u.replace(/[.,;:!?)]+$/, '');
        urls.add(cleaned);
    }
    // Bare domains → convert to https://
    const domainMatches = text.match(DOMAIN_RE) || [];
    for (const d of domainMatches) {
        const domain = d.toLowerCase();
        // Skip if already captured as full URL
        if ([...urls].some((u) => u.includes(domain)))
            continue;
        urls.add(`https://${domain}`);
    }
    return [...urls];
}
async function parseDocument(filePath, originalFilename) {
    const ext = node_path_1.default.extname(originalFilename).toLowerCase();
    if (ext === '.pdf') {
        const buf = await promises_1.default.readFile(filePath);
        const out = await (0, pdf_parse_1.default)(buf);
        const text = out.text || '';
        return {
            type: 'pdf',
            filename: originalFilename,
            text,
            textPreview: text.slice(0, 2000),
            tables: [],
            urls: extractUrls(text),
        };
    }
    if (ext === '.xlsx' || ext === '.xls') {
        const wb = XLSX.readFile(filePath);
        const tables = wb.SheetNames.map((name) => ({
            name,
            rows: XLSX.utils.sheet_to_json(wb.Sheets[name]),
        }));
        // Build text from all cell values for classification
        const text = tables
            .flatMap((t) => t.rows.map((r) => Object.values(r).join(' ')))
            .join('\n');
        return {
            type: 'excel',
            filename: originalFilename,
            text,
            textPreview: text.slice(0, 2000),
            tables,
            urls: extractUrls(text),
        };
    }
    if (ext === '.csv') {
        const content = await promises_1.default.readFile(filePath, 'utf8');
        // Use XLSX for robust CSV parsing
        const wb = XLSX.read(content, { type: 'string' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = sheet ? XLSX.utils.sheet_to_json(sheet) : [];
        const text = content;
        return {
            type: 'csv',
            filename: originalFilename,
            text,
            textPreview: text.slice(0, 2000),
            tables: [{ name: 'Sheet1', rows }],
            urls: extractUrls(text),
        };
    }
    if (ext === '.txt' || ext === '.md' || ext === '.json') {
        const text = await promises_1.default.readFile(filePath, 'utf8');
        return {
            type: 'text',
            filename: originalFilename,
            text,
            textPreview: text.slice(0, 2000),
            tables: [],
            urls: extractUrls(text),
        };
    }
    // Unsupported — try as text
    try {
        const text = await promises_1.default.readFile(filePath, 'utf8');
        return {
            type: 'unknown',
            filename: originalFilename,
            text: text.slice(0, 50000),
            textPreview: text.slice(0, 2000),
            tables: [],
            urls: extractUrls(text.slice(0, 50000)),
        };
    }
    catch {
        return {
            type: 'unknown',
            filename: originalFilename,
            text: '',
            textPreview: '',
            tables: [],
            urls: [],
        };
    }
}
