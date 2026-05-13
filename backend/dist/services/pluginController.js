"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PluginController = void 0;
const plugin_1 = require("../core/plugin");
exports.PluginController = {
    async list(_req, res) {
        const items = await (0, plugin_1.listAvailablePlugins)();
        res.json({ items });
    }
};
