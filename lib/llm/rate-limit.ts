import 'server-only';

import { createHash } from 'node:crypto';
import { createClient, type RedisClientType } from 'redis';

import { isTestEnvironment } from '@/lib/constants';

export interface LlmRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfter: number;
}

const WINDOW_IN_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 40;
const MEMORY_BUCKETS = new Map<string, number[]>();

let redisClientPromise: Promise<RedisClientType | null> | null = null;

function getBucketKey(type: 'user' | 'key', id: string) {
  return `${type}:${id}`;
}

function hashCredentials(apiKey: string | null | undefined, baseUrl: string | null | undefined) {
  if (!apiKey) {
    return null;
  }

  const hash = createHash('sha256');
  hash.update(apiKey);
  hash.update('::');

  if (baseUrl) {
    hash.update(baseUrl);
  }

  return hash.digest('hex');
}

async function getRedisClient(): Promise<RedisClientType | null> {
  const url = process.env.REDIS_URL;

  if (!url || isTestEnvironment) {
    return null;
  }

  if (!redisClientPromise) {
    redisClientPromise = (async () => {
      try {
        const client = createClient({ url });
        client.on('error', (error) => {
          console.error('[llm-rate-limit] Redis client error', error);
        });
        await client.connect();
        return client;
      } catch (error) {
        console.error('[llm-rate-limit] Unable to connect to Redis', error);
        return null;
      }
    })();
  }

  return redisClientPromise;
}

function applyMemoryLimit(bucket: string, timestamp: number): LlmRateLimitResult {
  const existing = MEMORY_BUCKETS.get(bucket) ?? [];
  const fresh = existing.filter((entry) => timestamp - entry < WINDOW_IN_MS);

  if (fresh.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = fresh[0] ?? timestamp;
    const retryAfter = Math.max(0, WINDOW_IN_MS - (timestamp - oldest));
    MEMORY_BUCKETS.set(bucket, fresh);

    return {
      allowed: false,
      remaining: 0,
      retryAfter,
    };
  }

  fresh.push(timestamp);
  MEMORY_BUCKETS.set(bucket, fresh);

  return {
    allowed: true,
    remaining: MAX_REQUESTS_PER_WINDOW - fresh.length,
    retryAfter: 0,
  };
}

async function applyRedisLimit(
  client: RedisClientType,
  bucket: string,
  timestamp: number,
): Promise<LlmRateLimitResult> {
  const key = `llm:math:${bucket}`;
  const windowStart = timestamp - WINDOW_IN_MS;

  await client.zRemRangeByScore(key, 0, windowStart);

  const currentCount = await client.zCard(key);

  if (currentCount >= MAX_REQUESTS_PER_WINDOW) {
    await client.expire(key, Math.ceil(WINDOW_IN_MS / 1000));

    const entries = await client.zRangeWithScores(key, 0, 0);
    const oldestScore = entries[0]?.score ?? timestamp;
    const retryAfter = Math.max(
      0,
      WINDOW_IN_MS - (timestamp - Number(oldestScore)),
    );

    return {
      allowed: false,
      remaining: 0,
      retryAfter,
    };
  }

  const memberId = `${timestamp}:${Math.random().toString(36).slice(2, 10)}`;
  await client.zAdd(key, [{ score: timestamp, value: memberId }]);
  await client.expire(key, Math.ceil(WINDOW_IN_MS / 1000));

  const remaining = Math.max(
    0,
    MAX_REQUESTS_PER_WINDOW - (currentCount + 1),
  );

  return {
    allowed: true,
    remaining,
    retryAfter: 0,
  };
}

export async function enforceLlmRateLimit({
  userId,
  apiKey,
  baseUrl,
  timestamp,
}: {
  userId: string;
  apiKey: string;
  baseUrl?: string | null;
  timestamp?: number;
}): Promise<LlmRateLimitResult> {
  const now = timestamp ?? Date.now();
  const bucketIdentifiers = [getBucketKey('user', userId)];
  const keyHash = hashCredentials(apiKey, baseUrl ?? null);

  if (keyHash) {
    bucketIdentifiers.push(getBucketKey('key', keyHash));
  }

  const client = await getRedisClient();
  let remaining = MAX_REQUESTS_PER_WINDOW;

  for (const bucket of bucketIdentifiers) {
    const result = client
      ? await applyRedisLimit(client, bucket, now)
      : applyMemoryLimit(bucket, now);

    if (!result.allowed) {
      return result;
    }

    remaining = Math.min(remaining, result.remaining);
  }

  return {
    allowed: true,
    remaining,
    retryAfter: 0,
  };
}

export function resetLlmRateLimit(userId?: string, apiKey?: string, baseUrl?: string | null) {
  if (userId) {
    MEMORY_BUCKETS.delete(getBucketKey('user', userId));
  }

  if (apiKey) {
    const keyHash = hashCredentials(apiKey, baseUrl ?? null);

    if (keyHash) {
      MEMORY_BUCKETS.delete(getBucketKey('key', keyHash));
    }
  }

  if (!userId && !apiKey) {
    MEMORY_BUCKETS.clear();
  }
}
