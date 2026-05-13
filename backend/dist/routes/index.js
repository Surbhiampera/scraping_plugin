"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.router = void 0;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const scrapeController_1 = require("../services/scrapeController");
const uploadController_1 = require("../services/uploadController");
const configController_1 = require("../services/configController");
const dataController_1 = require("../services/dataController");
const jobController_1 = require("../services/jobController");
const pluginController_1 = require("../services/pluginController");
const uploadDir = process.env.UPLOAD_DIR || node_path_1.default.join(process.cwd(), 'uploads');
node_fs_1.default.mkdirSync(uploadDir, { recursive: true });
const upload = (0, multer_1.default)({ dest: uploadDir });
exports.router = (0, express_1.Router)();
exports.router.get('/health', (req, res) => res.json({ ok: true }));
// Scraping
exports.router.post('/scrape/url', scrapeController_1.ScrapeController.scrapeUrl);
exports.router.post('/scrape/run', scrapeController_1.ScrapeController.runJob);
exports.router.post('/scrape/crawl', scrapeController_1.ScrapeController.crawlSite);
exports.router.post('/scrape/crawl/start', scrapeController_1.ScrapeController.crawlStartBackground);
exports.router.get('/crawl/status', scrapeController_1.ScrapeController.crawlStatus);
exports.router.post('/crawl/stop', scrapeController_1.ScrapeController.crawlStop);
exports.router.post('/scrape/smart/start', scrapeController_1.ScrapeController.smartStart);
// Configs
exports.router.get('/configs', configController_1.ConfigController.list);
exports.router.post('/configs', configController_1.ConfigController.createOrUpdate);
exports.router.get('/configs/:id', configController_1.ConfigController.getById);
// Data
exports.router.get('/data', dataController_1.DataController.list);
exports.router.get('/data/:id', dataController_1.DataController.getById);
exports.router.get('/data/:id/products', dataController_1.DataController.getProducts);
// Uploads & document parsing
exports.router.post('/upload', upload.single('file'), uploadController_1.UploadController.upload);
exports.router.post('/parse/document', upload.single('file'), uploadController_1.UploadController.parseDocument);
// Document analysis & classification
exports.router.post('/documents/analyze', upload.single('file'), uploadController_1.UploadController.analyzeDocument);
exports.router.get('/documents', uploadController_1.UploadController.listAnalyses);
exports.router.get('/documents/:id', uploadController_1.UploadController.getAnalysis);
exports.router.post('/documents/:id/trigger', uploadController_1.UploadController.triggerScrape);
// Jobs
exports.router.get('/jobs', jobController_1.JobController.list);
exports.router.post('/jobs', jobController_1.JobController.create);
exports.router.get('/jobs/:id', jobController_1.JobController.getById);
// Plugins
exports.router.get('/plugins', pluginController_1.PluginController.list);
