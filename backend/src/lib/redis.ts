import { createClient, RedisClientType } from 'redis';
import { config } from '../config';

export const redis: RedisClientType = createClient({ url: config.redisUrl });
redis.on('error', (error: Error) => {
  console.error('Redis error:', error.message);
});

export async function connectRedis(): Promise<void> {
  if (!redis.isOpen) await redis.connect();
}

export async function closeRedis(): Promise<void> {
  if (redis.isOpen) await redis.quit();
}
