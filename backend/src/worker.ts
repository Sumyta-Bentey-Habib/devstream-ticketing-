import { now } from './lib/clock';
import { closePool } from './lib/db';
import { closeRedis, connectRedis, redis } from './lib/redis';
import { expireHolds, processPendingJobs } from './services/payments';

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  await connectRedis();
  console.log('Worker started');
  let running = true;
  const stop = () => {
    running = false;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  while (running) {
    try {
      // Redis wakes us immediately when a ticket job is queued. PostgreSQL's
      // jobs table is still the source of truth, so a crash before the Redis
      // push is recovered by the scan below.
      const wake = await redis.blPop('jobs', 1);
      const at = now();
      await processPendingJobs(at);
      await expireHolds(at);
      if (wake) void wake;
    } catch (error) {
      console.error('Worker loop error:', (error as Error).message);
      await sleep(1000);
    }
  }

  await closePool();
  await closeRedis();
}

main().catch((error) => {
  console.error('Worker failed:', error);
  process.exit(1);
});
