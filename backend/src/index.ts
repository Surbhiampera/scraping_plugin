import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import pino from 'pino';
import pinoHttp from 'pino-http';
import 'express-async-errors';

import { router as apiRouter } from './routes';
import { errorHandler } from './utils/errorHandler';

const logger = pino({ level: process.env.LOG_LEVEL || 'info' });

async function bootstrap() {
  const app = express();

  app.use(cors());
  app.use(helmet());
  app.use(express.json({ limit: '10mb' }));
  app.use(pinoHttp({ logger }));

  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/scraping_plugin';
  await mongoose.connect(mongoUri);
  logger.info({ mongoUri }, 'Connected to MongoDB');

  app.use('/api', apiRouter);

  app.use(errorHandler);

  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => logger.info(`API listening on :${port}`));
}

bootstrap().catch((err) => {
  logger.error(err, 'Bootstrap error');
  process.exit(1);
});
