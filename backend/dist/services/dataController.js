"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DataController = void 0;
const common_1 = require("../models/common");
exports.DataController = {
    async list(req, res) {
        const items = await common_1.ScrapedData.find().sort({ createdAt: -1 }).limit(100);
        res.json({ items });
    },
    async getById(req, res) {
        const item = await common_1.ScrapedData.findById(req.params.id);
        if (!item)
            return res.status(404).json({ error: 'not found' });
        res.json(item);
    },
    async getProducts(req, res) {
        const item = await common_1.ScrapedData.findById(req.params.id);
        if (!item)
            return res.status(404).json({ error: 'not found' });
        const products = item.data?.products || [];
        res.json({ products, count: products.length, url: item.url, website: item.website });
    },
};
