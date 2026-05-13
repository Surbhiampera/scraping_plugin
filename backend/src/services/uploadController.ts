import type { Request, Response } from 'express';
import { parseDocument } from '../core/document/documentParser';
import { analyzeDocument } from '../core/document/documentClassifier';
import { DocumentAnalysis } from '../models/common';
import { smartScrapeStart } from '../core/smartScrape';
import { getCrawlStatus } from '../core/crawler';

export const UploadController = {
  async upload(req: Request, res: Response) {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    return res.json({ ok: true, filename: req.file.filename, original: req.file.originalname });
  },

  async parseDocument(req: Request, res: Response) {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    try {
      const parsed = await parseDocument(req.file.path, req.file.originalname);
      return res.json({ type: parsed.type, text: parsed.text, tables: parsed.tables, urls: parsed.urls });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  },

  async analyzeDocument(req: Request, res: Response) {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const autoTrigger = req.body?.autoTrigger === 'true' || req.body?.autoTrigger === true;

    try {
      // 1. Parse document
      const parsed = await parseDocument(req.file.path, req.file.originalname);

      // 2. Analyze (classify + extract entities + score candidates)
      const analysis = await analyzeDocument(parsed);

      // 3. Save to DB
      const doc = await DocumentAnalysis.create({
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
      let triggerResult: any = null;
      if (autoTrigger && analysis.websiteCandidates.length > 0) {
        const crawlStatus = getCrawlStatus();
        if (crawlStatus.status === 'running') {
          triggerResult = { triggered: false, reason: 'crawl-already-running' };
        } else {
          const topCandidate = analysis.websiteCandidates[0];
          try {
            await smartScrapeStart(topCandidate.url);
            doc.triggerStatus = 'triggered';
            doc.triggeredUrl = topCandidate.url;
            await doc.save();
            triggerResult = { triggered: true, url: topCandidate.url, domain: topCandidate.domain };
          } catch (e: any) {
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
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  },

  async getAnalysis(req: Request, res: Response) {
    const doc = await DocumentAnalysis.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'not found' });
    return res.json(doc);
  },

  async listAnalyses(_req: Request, res: Response) {
    const items = await DocumentAnalysis.find().sort({ createdAt: -1 }).limit(50);
    return res.json({ items });
  },

  async triggerScrape(req: Request, res: Response) {
    const doc = await DocumentAnalysis.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'not found' });

    const { url } = req.body as { url?: string };
    const targetUrl = url || doc.websiteCandidates?.[0]?.url;
    if (!targetUrl) return res.status(400).json({ error: 'no target URL' });

    const crawlStatus = getCrawlStatus();
    if (crawlStatus.status === 'running') {
      return res.json({ triggered: false, reason: 'crawl-already-running' });
    }

    try {
      await smartScrapeStart(targetUrl);
      doc.triggerStatus = 'triggered';
      doc.triggeredUrl = targetUrl;
      await doc.save();
      return res.json({ triggered: true, url: targetUrl });
    } catch (e: any) {
      doc.triggerStatus = 'failed';
      await doc.save();
      return res.json({ triggered: false, reason: e.message });
    }
  },
};
