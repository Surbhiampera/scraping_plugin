import type { Request, Response } from 'express';
import { ScrapingConfig } from '../models/common';

export const ConfigController = {
  async list(req: Request, res: Response) {
    const items = await ScrapingConfig.find().sort({ updatedAt: -1 }).limit(100);
    res.json({ items });
  },
  async getById(req: Request, res: Response) {
    const item = await ScrapingConfig.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'not found' });
    res.json(item);
  },
  async createOrUpdate(req: Request, res: Response) {
    const { website, name, selectors, pagination, transforms, validations } = req.body as any;
    if (!website || !name || !selectors) return res.status(400).json({ error: 'website, name, selectors required' });
    const existing = await ScrapingConfig.findOne({ website, name }).sort({ version: -1 });
    const version = existing ? existing.version + 1 : 1;
    const item = await ScrapingConfig.create({ website, name, selectors, pagination, transforms, validations, version });
    res.json({ ok: true, id: item._id, version });
  },
};
