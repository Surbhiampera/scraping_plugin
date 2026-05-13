"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const mongoose_1 = __importDefault(require("mongoose"));
const pino_1 = __importDefault(require("pino"));
const pino_http_1 = __importDefault(require("pino-http"));
require("express-async-errors");
const routes_1 = require("./routes");
const errorHandler_1 = require("./utils/errorHandler");
const logger = (0, pino_1.default)({ level: process.env.LOG_LEVEL || 'info' });
async function bootstrap() {
    const app = (0, express_1.default)();
    app.use((0, cors_1.default)());
    app.use((0, helmet_1.default)());
    app.use(express_1.default.json({ limit: '10mb' }));
    app.use((0, pino_http_1.default)({ logger }));
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/scraping_plugin';
    await mongoose_1.default.connect(mongoUri);
    logger.info({ mongoUri }, 'Connected to MongoDB');
    app.use('/api', routes_1.router);
    app.use(errorHandler_1.errorHandler);
    const port = Number(process.env.PORT || 4000);
    app.listen(port, () => logger.info(`API listening on :${port}`));
}
bootstrap().catch((err) => {
    logger.error(err, 'Bootstrap error');
    process.exit(1);
});
