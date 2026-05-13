import mongoose, { Schema, Document } from 'mongoose';

export interface WebsiteDoc extends Document {
  domain: string;
  robotsTxt?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WebsiteSchema = new Schema<WebsiteDoc>({
  domain: { type: String, required: true, unique: true },
  robotsTxt: String,
}, { timestamps: true });

export const Website = mongoose.model<WebsiteDoc>('Website', WebsiteSchema);

export interface ScrapingConfigDoc extends Document {
  website: string; // domain
  name: string; // human label
  version: number;
  selectors: Record<string, string>;
  pagination?: {
    nextSelector?: string;
    maxPages?: number;
  };
  transforms?: Record<string, string>; // JS expressions
  validations?: Record<string, string>; // zod-like rules (stringified)
  createdAt: Date;
  updatedAt: Date;
}

const ScrapingConfigSchema = new Schema<ScrapingConfigDoc>({
  website: { type: String, required: true },
  name: { type: String, required: true },
  version: { type: Number, default: 1 },
  selectors: { type: Schema.Types.Mixed, default: {} },
  pagination: { type: Schema.Types.Mixed },
  transforms: { type: Schema.Types.Mixed },
  validations: { type: Schema.Types.Mixed },
}, { timestamps: true });

export const ScrapingConfig = mongoose.model<ScrapingConfigDoc>('ScrapingConfig', ScrapingConfigSchema);

export interface ScrapedDataDoc extends Document {
  website: string;
  url: string;
  configId?: string;
  data: any;
  scrapeDate: Date;
}

const ScrapedDataSchema = new Schema<ScrapedDataDoc>({
  website: { type: String, required: true },
  url: { type: String, required: true },
  configId: String,
  data: Schema.Types.Mixed,
  scrapeDate: { type: Date, default: Date.now },
}, { timestamps: true });

export const ScrapedData = mongoose.model<ScrapedDataDoc>('ScrapedData', ScrapedDataSchema);

export interface JobDoc extends Document {
  type: 'url' | 'plugin';
  url?: string;
  plugin?: string; // domain or plugin id
  status: 'pending' | 'running' | 'completed' | 'failed';
  logs: string[];
}

const JobSchema = new Schema<JobDoc>({
  type: { type: String, required: true },
  url: String,
  plugin: String,
  status: { type: String, default: 'pending' },
  logs: { type: [String], default: [] },
}, { timestamps: true });

export const Job = mongoose.model<JobDoc>('Job', JobSchema);

export interface LogDoc extends Document {
  level: 'info' | 'warn' | 'error';
  message: string;
  meta?: any;
}

const LogSchema = new Schema<LogDoc>({
  level: { type: String, required: true },
  message: { type: String, required: true },
  meta: Schema.Types.Mixed,
}, { timestamps: true });

export const Log = mongoose.model<LogDoc>('Log', LogSchema);

export interface DocumentAnalysisDoc extends Document {
  filename: string;
  fileType: string;
  textPreview: string;
  classification: {
    industryType: string;
    confidence: number;
    signals: string[];
  };
  entities: {
    brands: string[];
    urls: string[];
    domains: string[];
    categories: string[];
    emails: string[];
    productCodes: string[];
  };
  websiteCandidates: Array<{
    url: string;
    domain: string;
    score: number;
    reasons: string[];
    hasPlugin: boolean;
    hasConfig: boolean;
  }>;
  summary: string;
  triggerStatus: 'none' | 'triggered' | 'completed' | 'failed';
  triggeredUrl: string;
  createdAt: Date;
  updatedAt: Date;
}

const DocumentAnalysisSchema = new Schema<DocumentAnalysisDoc>({
  filename: { type: String, required: true },
  fileType: { type: String, required: true },
  textPreview: String,
  classification: Schema.Types.Mixed,
  entities: Schema.Types.Mixed,
  websiteCandidates: [Schema.Types.Mixed],
  summary: String,
  triggerStatus: { type: String, default: 'none' },
  triggeredUrl: { type: String, default: '' },
}, { timestamps: true });

export const DocumentAnalysis = mongoose.model<DocumentAnalysisDoc>('DocumentAnalysis', DocumentAnalysisSchema);
