import type { Request, Response } from 'express';
import { ScrapedData } from '../models/common';

export const DataController = {
  async list(req: Request, res: Response) {
    const items = await ScrapedData.find().sort({ createdAt: -1 }).limit(100);
    res.json({ items });
  },
  async getById(req: Request, res: Response) {
    const item = await ScrapedData.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'not found' });
    res.json(item);
  },
  async getProducts(req: Request, res: Response) {
    const item = await ScrapedData.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'not found' });
    const products = item.data?.products || [];
    res.json({ products, count: products.length, url: item.url, website: item.website });
  },
};
