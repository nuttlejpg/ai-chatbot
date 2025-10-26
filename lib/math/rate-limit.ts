import type { UserType } from '@/app/(auth)/auth';
import {
  entitlementsByUserType,
  type MathEntitlements,
} from '../ai/entitlements';
import type {
  MathRateLimitCounters,
  MathRateLimitScope,
  MathRateLimitState,
} from './types';

const WINDOW_IN_MS = 60_000;
const DEFAULT_ENTITLEMENTS: MathEntitlements = {
  requestsPerMinute: 30,
  sessionRequestsPerMinute: 15,
  backoffMs: 10_000,
};

type BucketMap = Map<string, number[]>;
type ViolationMap = Map<string, number>;

const userBuckets: BucketMap = new Map();
const sessionBuckets: BucketMap = new Map();
const userViolations: ViolationMap = new Map();
const sessionViolations: ViolationMap = new Map();

interface TrackRateLimitOptions {
  userId: string;
  userType: UserType;
  sessionId?: string | null;
  timestamp?: number;
}

interface EvaluationResult {
  allowed: boolean;
  entries: number[];
  retryAfter: number;
  remainingBefore: number;
  remainingAfter: number;
}

function resolveMathEntitlements(userType: UserType): MathEntitlements {
  return entitlementsByUserType[userType]?.math ?? DEFAULT_ENTITLEMENTS;
}

function normalizeLimit(value: number | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return 0;
  }

  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.floor(value));
}

function sanitizeSessionId(sessionId?: string | null) {
  if (typeof sessionId !== 'string') {
    return null;
  }

  const trimmed = sessionId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function checkLimit(
  buckets: BucketMap,
  violations: ViolationMap,
  key: string,
  limit: number,
  timestamp: number,
  backoffMs: number,
): EvaluationResult {
  const existing = buckets.get(key) ?? [];
  const fresh = existing.filter((entry) => timestamp - entry < WINDOW_IN_MS);
  buckets.set(key, fresh);

  const normalizedLimit = normalizeLimit(limit);
  const remainingBefore = Math.max(0, normalizedLimit - fresh.length);

  if (normalizedLimit === 0) {
    const violationCount = (violations.get(key) ?? 0) + 1;
    violations.set(key, violationCount);
    const retryAfter = Math.max(backoffMs * violationCount, backoffMs);
    return {
      allowed: false,
      entries: fresh,
      retryAfter,
      remainingBefore: 0,
      remainingAfter: 0,
    };
  }

  if (fresh.length >= normalizedLimit) {
    const violationCount = (violations.get(key) ?? 0) + 1;
    violations.set(key, violationCount);

    const oldest = fresh[0];
    const windowRemainder =
      oldest === undefined
        ? WINDOW_IN_MS
        : Math.max(0, WINDOW_IN_MS - (timestamp - oldest));

    const retryAfter = Math.max(windowRemainder, backoffMs * violationCount);

    return {
      allowed: false,
      entries: fresh,
      retryAfter,
      remainingBefore: 0,
      remainingAfter: 0,
    };
  }

  violations.delete(key);

  const remainingAfter = Math.max(0, normalizedLimit - (fresh.length + 1));

  return {
    allowed: true,
    entries: fresh,
    retryAfter: 0,
    remainingBefore,
    remainingAfter,
  };
}

function buildCounters(
  remaining: number,
  limit: number,
): MathRateLimitCounters {
  return {
    remaining: Math.max(0, remaining),
    limit: normalizeLimit(limit),
  };
}

function buildBlockedState({
  scope,
  retryAfter,
  userEvaluation,
  sessionEvaluation,
  userLimit,
  sessionLimit,
}: {
  scope: MathRateLimitScope;
  retryAfter: number;
  userEvaluation: EvaluationResult;
  sessionEvaluation: EvaluationResult | null;
  userLimit: number;
  sessionLimit: number;
}): MathRateLimitState {
  return {
    allowed: false,
    remaining: 0,
    retryAfter,
    scope,
    user: buildCounters(userEvaluation.remainingBefore, userLimit),
    session: sessionEvaluation
      ? buildCounters(sessionEvaluation.remainingBefore, sessionLimit)
      : null,
  };
}

export function trackMathRateLimit({
  userId,
  userType,
  sessionId,
  timestamp = Date.now(),
}: TrackRateLimitOptions): MathRateLimitState {
  const entitlements = resolveMathEntitlements(userType);
  const userLimit = entitlements.requestsPerMinute;
  const sessionLimit = entitlements.sessionRequestsPerMinute;
  const backoffMs = Math.max(1_000, Math.floor(entitlements.backoffMs));

  const userEvaluation = checkLimit(
    userBuckets,
    userViolations,
    userId,
    userLimit,
    timestamp,
    backoffMs,
  );

  const normalizedSessionId = sanitizeSessionId(sessionId);
  const sessionEvaluation = normalizedSessionId
    ? checkLimit(
        sessionBuckets,
        sessionViolations,
        normalizedSessionId,
        sessionLimit,
        timestamp,
        backoffMs,
      )
    : null;

  if (!userEvaluation.allowed) {
    return buildBlockedState({
      scope: 'user',
      retryAfter: userEvaluation.retryAfter,
      userEvaluation,
      sessionEvaluation,
      userLimit,
      sessionLimit,
    });
  }

  if (sessionEvaluation && !sessionEvaluation.allowed) {
    return buildBlockedState({
      scope: 'session',
      retryAfter: sessionEvaluation.retryAfter,
      userEvaluation,
      sessionEvaluation,
      userLimit,
      sessionLimit,
    });
  }

  const userEntries = [...userEvaluation.entries, timestamp];
  userBuckets.set(userId, userEntries);

  const userCounters = buildCounters(userEvaluation.remainingAfter, userLimit);

  let sessionCounters: MathRateLimitCounters | null = null;

  if (sessionEvaluation && normalizedSessionId) {
    const sessionEntries = [...sessionEvaluation.entries, timestamp];
    sessionBuckets.set(normalizedSessionId, sessionEntries);
    sessionCounters = buildCounters(sessionEvaluation.remainingAfter, sessionLimit);
  }

  const remaining = sessionCounters
    ? Math.min(userCounters.remaining, sessionCounters.remaining)
    : userCounters.remaining;

  return {
    allowed: true,
    remaining,
    retryAfter: 0,
    user: userCounters,
    session: sessionCounters,
  };
}

type ResetOptions =
  | string
  | {
      userId?: string;
      sessionId?: string;
    };

export function resetMathRateLimit(target?: ResetOptions) {
  if (!target) {
    userBuckets.clear();
    sessionBuckets.clear();
    userViolations.clear();
    sessionViolations.clear();
    return;
  }

  if (typeof target === 'string') {
    userBuckets.delete(target);
    userViolations.delete(target);
    sessionBuckets.delete(target);
    sessionViolations.delete(target);
    return;
  }

  if (target.userId) {
    userBuckets.delete(target.userId);
    userViolations.delete(target.userId);
  }

  if (target.sessionId) {
    const normalizedSessionId = sanitizeSessionId(target.sessionId);
    if (normalizedSessionId) {
      sessionBuckets.delete(normalizedSessionId);
      sessionViolations.delete(normalizedSessionId);
    }
  }
}
