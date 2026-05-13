import type { Request, Response } from 'express';
import { Job } from '../models/common';

export const JobController = {
  async list(req: Request, res: Response) {
    const items = await Job.find().sort({ createdAt: -1 }).limit(100);
    res.json({ items });
  },
  async create(req: Request, res: Response) {
    const { type, url, plugin } = req.body as any;
    if (!type) return res.status(400).json({ error: 'type required' });
    const job = await Job.create({ type, url, plugin, status: 'pending' });
    res.json({ ok: true, id: job._id });
  },
  async getById(req: Request, res: Response) {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ error: 'not found' });
    res.json(job);
  },
};
