import express from 'express';
import cors from 'cors';
import pinoHttp from 'pino-http';
import path from 'path';
import { fileURLToPath } from 'url';
import { logger } from './lib/logger.js';
import apiRouter from './routes/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.use((pinoHttp as any)({ logger, redact: ['req.headers.authorization', 'req.headers.cookie'] }));
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', apiRouter);
  const publicDir = path.join(__dirname, '..', 'dist', 'public');
  app.use(express.static(publicDir));
  app.get(/(.*)/,  (_req, res) => { res.sendFile(path.join(publicDir, 'index.html')); });
  return app;
}
