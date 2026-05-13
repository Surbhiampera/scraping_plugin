"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfigController = void 0;
const common_1 = require("../models/common");
exports.ConfigController = {
    async list(req, res) {
        const items = await common_1.ScrapingConfig.find().sort({ updatedAt: -1 }).limit(100);
        res.json({ items });
    },
    async getById(req, res) {
        const item = await common_1.ScrapingConfig.findById(req.params.id);
        if (!item)
            return res.status(404).json({ error: 'not found' });
        res.json(item);
    },
    async createOrUpdate(req, res) {
        const { website, name, selectors, pagination, transforms, validations } = req.body;
        if (!website || !name || !selectors)
            return res.status(400).json({ error: 'website, name, selectors required' });
        const existing = await common_1.ScrapingConfig.findOne({ website, name }).sort({ version: -1 });
        const version = existing ? existing.version + 1 : 1;
        const item = await common_1.ScrapingConfig.create({ website, name, selectors, pagination, transforms, validations, version });
        res.json({ ok: true, id: item._id, version });
    },
};
