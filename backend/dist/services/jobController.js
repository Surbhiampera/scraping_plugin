"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JobController = void 0;
const common_1 = require("../models/common");
exports.JobController = {
    async list(req, res) {
        const items = await common_1.Job.find().sort({ createdAt: -1 }).limit(100);
        res.json({ items });
    },
    async create(req, res) {
        const { type, url, plugin } = req.body;
        if (!type)
            return res.status(400).json({ error: 'type required' });
        const job = await common_1.Job.create({ type, url, plugin, status: 'pending' });
        res.json({ ok: true, id: job._id });
    },
    async getById(req, res) {
        const job = await common_1.Job.findById(req.params.id);
        if (!job)
            return res.status(404).json({ error: 'not found' });
        res.json(job);
    },
};
