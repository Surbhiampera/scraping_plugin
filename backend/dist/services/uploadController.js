"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UploadController = void 0;
const documentParser_1 = require("../core/document/documentParser");
const documentClassifier_1 = require("../core/document/documentClassifier");
const common_1 = require("../models/common");
const smartScrape_1 = require("../core/smartScrape");
const crawler_1 = require("../core/crawler");
exports.UploadController = {
    async upload(req, res) {
        if (!req.file)
            return res.status(400).json({ error: 'file required' });
        return res.json({ ok: true, filename: req.file.filename, original: req.file.originalname });
    },
    async parseDocument(req, res) {
        if (!req.file)
            return res.status(400).json({ error: 'file required' });
        try {
            const parsed = await (0, documentParser_1.parseDocument)(req.file.path, req.file.originalname);
            return res.json({ type: parsed.type, text: parsed.text, tables: parsed.tables, urls: parsed.urls });
        }
        catch (e) {
            return res.status(500).json({ error: e.message });
        }
    },
    async analyzeDocument(req, res) {
        if (!req.file)
            return res.status(400).json({ error: 'file required' });
        const autoTrigger = req.body?.autoTrigger === 'true' || req.body?.autoTrigger === true;
        try {
            // 1. Parse document
            const parsed = await (0, documentParser_1.parseDocument)(req.file.path, req.file.originalname);
            // 2. Analyze (classify + extract entities + score candidates)
            const analysis = await (0, documentClassifier_1.analyzeDocument)(parsed);
            // 3. Save to DB
            const doc = await common_1.DocumentAnalysis.create({
                filename: req.file.originalname,
                fileType: parsed.type,
                textPreview: parsed.textPreview,
                classification: analysis.classification,
                entities: analysis.entities,
                websiteCandidates: analysis.websiteCandidates,
                summary: analysis.summary,
                triggerStatus: 'none',
                triggeredUrl: '',
            });
            // 4. Auto-trigger top candidate if requested
            let triggerResult = null;
            if (autoTrigger && analysis.websiteCandidates.length > 0) {
                const crawlStatus = (0, crawler_1.getCrawlStatus)();
                if (crawlStatus.status === 'running') {
                    triggerResult = { triggered: false, reason: 'crawl-already-running' };
                }
                else {
                    const topCandidate = analysis.websiteCandidates[0];
                    try {
                        await (0, smartScrape_1.smartScrapeStart)(topCandidate.url);
                        doc.triggerStatus = 'triggered';
                        doc.triggeredUrl = topCandidate.url;
                        await doc.save();
                        triggerResult = { triggered: true, url: topCandidate.url, domain: topCandidate.domain };
                    }
                    catch (e) {
                        doc.triggerStatus = 'failed';
                        await doc.save();
                        triggerResult = { triggered: false, reason: e.message };
                    }
                }
            }
            return res.json({
                ok: true,
                analysisId: doc._id,
                classification: analysis.classification,
                entities: analysis.entities,
                websiteCandidates: analysis.websiteCandidates,
                summary: analysis.summary,
                triggerResult,
            });
        }
        catch (e) {
            return res.status(500).json({ error: e.message });
        }
    },
    async getAnalysis(req, res) {
        const doc = await common_1.DocumentAnalysis.findById(req.params.id);
        if (!doc)
            return res.status(404).json({ error: 'not found' });
        return res.json(doc);
    },
    async listAnalyses(_req, res) {
        const items = await common_1.DocumentAnalysis.find().sort({ createdAt: -1 }).limit(50);
        return res.json({ items });
    },
    async triggerScrape(req, res) {
        const doc = await common_1.DocumentAnalysis.findById(req.params.id);
        if (!doc)
            return res.status(404).json({ error: 'not found' });
        const { url } = req.body;
        const targetUrl = url || doc.websiteCandidates?.[0]?.url;
        if (!targetUrl)
            return res.status(400).json({ error: 'no target URL' });
        const crawlStatus = (0, crawler_1.getCrawlStatus)();
        if (crawlStatus.status === 'running') {
            return res.json({ triggered: false, reason: 'crawl-already-running' });
        }
        try {
            await (0, smartScrape_1.smartScrapeStart)(targetUrl);
            doc.triggerStatus = 'triggered';
            doc.triggeredUrl = targetUrl;
            await doc.save();
            return res.json({ triggered: true, url: targetUrl });
        }
        catch (e) {
            doc.triggerStatus = 'failed';
            await doc.save();
            return res.json({ triggered: false, reason: e.message });
        }
    },
};
