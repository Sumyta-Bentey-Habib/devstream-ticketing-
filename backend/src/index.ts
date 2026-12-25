import http from 'node:http';
import { createApp } from './app';
import { config } from './config';
import { now } from './lib/clock';
import { closePool } from './lib/db';
import { closeRedis, connectRedis } from './lib/redis';
import { startRealtime } from './lib/realtime';

export interface RunningServer {
  port: number;
  close: () => Promise<void>;
}

export async function startServer(port: number = config.port): Promise<RunningServer> {
  await connectRedis();
  const app = createApp();
  const server = http.createServer(app);
  const stopRealtime = await startRealtime(server);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve());
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  return {
    port: actualPort,
    close: async () => {
      await stopRealtime();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

if (require.main === module) {
  let running: RunningServer | null = null;
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down`);
    try {
      if (running) await running.close();
      await closePool();
      await closeRedis();
    } finally {
      process.exit(0);
    }
  };

  startServer()
    .then((instance) => {
      running = instance;
      console.log(`API listening on http://localhost:${instance.port} at ${now().toISOString()}`);
    })
    .catch((error) => {
      console.error('Could not start server:', error);
      process.exit(1);
    });

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
