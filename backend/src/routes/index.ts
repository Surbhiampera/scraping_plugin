import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';

import { ScrapeController } from '../services/scrapeController';
import { UploadController } from '../services/uploadController';
import { ConfigController } from '../services/configController';
import { DataController } from '../services/dataController';
import { JobController } from '../services/jobController';
import { PluginController } from '../services/pluginController';

const uploadDir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir });

export const router = Router();

router.get('/health', (req, res) => res.json({ ok: true }));

// Scraping
router.post('/scrape/url', ScrapeController.scrapeUrl);
router.post('/scrape/run', ScrapeController.runJob);
router.post('/scrape/crawl', ScrapeController.crawlSite);
router.post('/scrape/crawl/start', ScrapeController.crawlStartBackground);
router.get('/crawl/status', ScrapeController.crawlStatus);
router.post('/crawl/stop', ScrapeController.crawlStop);
router.post('/scrape/smart/start', ScrapeController.smartStart);

// E-commerce crawl (Amazon, Walmart, ...) — full listing + product pipeline
router.post('/scrape/ecommerce', ScrapeController.ecommerce);
router.get('/ecommerce/adapters', ScrapeController.ecommerceAdapters);

// Configs
router.get('/configs', ConfigController.list);
router.post('/configs', ConfigController.createOrUpdate);
router.get('/configs/:id', ConfigController.getById);

// Data
router.get('/data', DataController.list);
router.get('/data/:id', DataController.getById);
router.get('/data/:id/products', DataController.getProducts);

// Uploads & document parsing
router.post('/upload', upload.single('file'), UploadController.upload);
router.post('/parse/document', upload.single('file'), UploadController.parseDocument);

// Document analysis & classification
router.post('/documents/analyze', upload.single('file'), UploadController.analyzeDocument);
router.get('/documents', UploadController.listAnalyses);
router.get('/documents/:id', UploadController.getAnalysis);
router.post('/documents/:id/trigger', UploadController.triggerScrape);

// Jobs
router.get('/jobs', JobController.list);
router.post('/jobs', JobController.create);
router.get('/jobs/:id', JobController.getById);

// Plugins
router.get('/plugins', PluginController.list);
