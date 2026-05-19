import 'dotenv/config';
import { createApp } from './app.js';
import { initDb } from './db/index.js';
import { logger } from './lib/logger.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);

async function main() {
  await initDb();
  const app = createApp();
  app.listen(PORT, '127.0.0.1', () => {
    logger.info({ port: PORT }, `AI Dev Pipeline v3 running at http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});
