"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DocumentAnalysis = exports.Log = exports.Job = exports.ScrapedData = exports.ScrapingConfig = exports.Website = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const WebsiteSchema = new mongoose_1.Schema({
    domain: { type: String, required: true, unique: true },
    robotsTxt: String,
}, { timestamps: true });
exports.Website = mongoose_1.default.model('Website', WebsiteSchema);
const ScrapingConfigSchema = new mongoose_1.Schema({
    website: { type: String, required: true },
    name: { type: String, required: true },
    version: { type: Number, default: 1 },
    selectors: { type: mongoose_1.Schema.Types.Mixed, default: {} },
    pagination: { type: mongoose_1.Schema.Types.Mixed },
    transforms: { type: mongoose_1.Schema.Types.Mixed },
    validations: { type: mongoose_1.Schema.Types.Mixed },
}, { timestamps: true });
exports.ScrapingConfig = mongoose_1.default.model('ScrapingConfig', ScrapingConfigSchema);
const ScrapedDataSchema = new mongoose_1.Schema({
    website: { type: String, required: true },
    url: { type: String, required: true },
    configId: String,
    data: mongoose_1.Schema.Types.Mixed,
    scrapeDate: { type: Date, default: Date.now },
}, { timestamps: true });
exports.ScrapedData = mongoose_1.default.model('ScrapedData', ScrapedDataSchema);
const JobSchema = new mongoose_1.Schema({
    type: { type: String, required: true },
    url: String,
    plugin: String,
    status: { type: String, default: 'pending' },
    logs: { type: [String], default: [] },
}, { timestamps: true });
exports.Job = mongoose_1.default.model('Job', JobSchema);
const LogSchema = new mongoose_1.Schema({
    level: { type: String, required: true },
    message: { type: String, required: true },
    meta: mongoose_1.Schema.Types.Mixed,
}, { timestamps: true });
exports.Log = mongoose_1.default.model('Log', LogSchema);
const DocumentAnalysisSchema = new mongoose_1.Schema({
    filename: { type: String, required: true },
    fileType: { type: String, required: true },
    textPreview: String,
    classification: mongoose_1.Schema.Types.Mixed,
    entities: mongoose_1.Schema.Types.Mixed,
    websiteCandidates: [mongoose_1.Schema.Types.Mixed],
    summary: String,
    triggerStatus: { type: String, default: 'none' },
    triggeredUrl: { type: String, default: '' },
}, { timestamps: true });
exports.DocumentAnalysis = mongoose_1.default.model('DocumentAnalysis', DocumentAnalysisSchema);
