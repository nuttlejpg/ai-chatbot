import type { MathRateLimitState } from './types';

const WINDOW_IN_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 40;

const buckets = new Map<string, number[]>();

export function trackMathRateLimit(
  userId: string,
  timestamp = Date.now(),
): MathRateLimitState {
  const existing = buckets.get(userId) ?? [];
  const fresh = existing.filter((entry) => timestamp - entry < WINDOW_IN_MS);

  if (fresh.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = fresh[0];
    const retryAfter = Math.max(0, WINDOW_IN_MS - (timestamp - oldest));
    buckets.set(userId, fresh);
    return {
      allowed: false,
      remaining: 0,
      retryAfter,
    };
  }

  fresh.push(timestamp);
  buckets.set(userId, fresh);

  return {
    allowed: true,
    remaining: MAX_REQUESTS_PER_WINDOW - fresh.length,
    retryAfter: 0,
  };
}

export function resetMathRateLimit(userId?: string) {
  if (userId) {
    buckets.delete(userId);
    return;
  }

  buckets.clear();
}
