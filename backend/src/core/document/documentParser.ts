import fs from 'node:fs/promises';
import path from 'node:path';
import pdf from 'pdf-parse';
import * as XLSX from 'xlsx';

export type ParsedDocument = {
  type: 'pdf' | 'excel' | 'csv' | 'text' | 'unknown';
  filename: string;
  text: string;
  textPreview: string;
  tables: Array<{ name: string; rows: any[] }>;
  urls: string[];
};

const URL_RE = /https?:\/\/[^\s<>"')\]},]+/gi;
const DOMAIN_RE = /(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|org|net|io|co|in|uk|de|fr|edu|gov|mil|int|us|ca|au|jp|cn|ru|br|za|mx|sg|hk|nz|se|no|dk|ch|nl|be|at|it|es|pt|pl|cz|hu|tr|kr|tw|my|ph|th|id|vn|ae|sa|il)(?:\.[a-z]{2})?)/gi;

function extractUrls(text: string): string[] {
  const urls = new Set<string>();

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
    if ([...urls].some((u) => u.includes(domain))) continue;
    urls.add(`https://${domain}`);
  }

  return [...urls];
}

export async function parseDocument(filePath: string, originalFilename: string): Promise<ParsedDocument> {
  const ext = path.extname(originalFilename).toLowerCase();

  if (ext === '.pdf') {
    const buf = await fs.readFile(filePath);
    const out = await pdf(buf);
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
      rows: XLSX.utils.sheet_to_json(wb.Sheets[name]) as any[],
    }));
    // Build text from all cell values for classification
    const text = tables
      .flatMap((t) => t.rows.map((r: any) => Object.values(r).join(' ')))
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
    const content = await fs.readFile(filePath, 'utf8');
    // Use XLSX for robust CSV parsing
    const wb = XLSX.read(content, { type: 'string' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = sheet ? (XLSX.utils.sheet_to_json(sheet) as any[]) : [];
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
    const text = await fs.readFile(filePath, 'utf8');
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
    const text = await fs.readFile(filePath, 'utf8');
    return {
      type: 'unknown',
      filename: originalFilename,
      text: text.slice(0, 50000),
      textPreview: text.slice(0, 2000),
      tables: [],
      urls: extractUrls(text.slice(0, 50000)),
    };
  } catch {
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
