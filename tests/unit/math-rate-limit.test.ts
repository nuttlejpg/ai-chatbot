import { afterEach, describe, expect, it } from 'vitest';

import { entitlementsByUserType } from '@/lib/ai/entitlements';
import { trackMathRateLimit, resetMathRateLimit } from '@/lib/math/rate-limit';

describe('math rate limiter', () => {
  const mathEntitlements = entitlementsByUserType.regular.math;
  const userId = 'rate-user';
  const sessionId = 'rate-session';

  afterEach(() => {
    resetMathRateLimit();
  });

  it('enforces the per-user window independently of the session scope', () => {
    const baseTimestamp = 1_000;

    for (let index = 0; index < mathEntitlements.requestsPerMinute; index += 1) {
      const state = trackMathRateLimit({
        userId,
        userType: 'regular',
        sessionId: null,
        timestamp: baseTimestamp + index,
      });

      expect(state.allowed).toBe(true);
      expect(state.user.limit).toBe(mathEntitlements.requestsPerMinute);
      expect(state.user.remaining).toBe(
        mathEntitlements.requestsPerMinute - (index + 1),
      );
      expect(state.session).toBeNull();
    }

    const blocked = trackMathRateLimit({
      userId,
      userType: 'regular',
      sessionId: null,
      timestamp: baseTimestamp + mathEntitlements.requestsPerMinute,
    });

    expect(blocked.allowed).toBe(false);
    expect(blocked.scope).toBe('user');
    expect(blocked.retryAfter).toBeGreaterThan(0);
    expect(blocked.user.remaining).toBe(0);
  });

  it('applies the session cap before the per-user cap when a session identifier is present', () => {
    const baseTimestamp = 2_000;

    for (
      let index = 0;
      index < mathEntitlements.sessionRequestsPerMinute;
      index += 1
    ) {
      const state = trackMathRateLimit({
        userId,
        userType: 'regular',
        sessionId,
        timestamp: baseTimestamp + index,
      });

      expect(state.allowed).toBe(true);
      expect(state.session?.remaining).toBe(
        mathEntitlements.sessionRequestsPerMinute - (index + 1),
      );
    }

    const blockedSession = trackMathRateLimit({
      userId,
      userType: 'regular',
      sessionId,
      timestamp:
        baseTimestamp + mathEntitlements.sessionRequestsPerMinute,
    });

    expect(blockedSession.allowed).toBe(false);
    expect(blockedSession.scope).toBe('session');
    expect(blockedSession.session?.remaining).toBe(0);
  });

  it('increases the retry-after period on repeated violations', () => {
    const baseTimestamp = 3_000;

    for (let index = 0; index < mathEntitlements.requestsPerMinute; index += 1) {
      const state = trackMathRateLimit({
        userId,
        userType: 'regular',
        sessionId: null,
        timestamp: baseTimestamp + index,
      });

      expect(state.allowed).toBe(true);
    }

    const firstBlocked = trackMathRateLimit({
      userId,
      userType: 'regular',
      sessionId: null,
      timestamp: baseTimestamp + mathEntitlements.requestsPerMinute,
    });

    const secondBlocked = trackMathRateLimit({
      userId,
      userType: 'regular',
      sessionId: null,
      timestamp: baseTimestamp + mathEntitlements.requestsPerMinute + 1,
    });

    expect(firstBlocked.retryAfter).toBeGreaterThan(0);
    expect(secondBlocked.retryAfter).toBeGreaterThan(firstBlocked.retryAfter);
  });

  it('resets counters for both user and session scopes', () => {
    const baseTimestamp = 4_000;

    for (let index = 0; index < mathEntitlements.sessionRequestsPerMinute; index += 1) {
      trackMathRateLimit({
        userId,
        userType: 'regular',
        sessionId,
        timestamp: baseTimestamp + index,
      });
    }

    const blocked = trackMathRateLimit({
      userId,
      userType: 'regular',
      sessionId,
      timestamp:
        baseTimestamp + mathEntitlements.sessionRequestsPerMinute,
    });

    expect(blocked.allowed).toBe(false);

    resetMathRateLimit({ userId, sessionId });

    const afterReset = trackMathRateLimit({
      userId,
      userType: 'regular',
      sessionId,
      timestamp: baseTimestamp + mathEntitlements.sessionRequestsPerMinute + 1,
    });

    expect(afterReset.allowed).toBe(true);
    expect(afterReset.user.remaining).toBe(
      mathEntitlements.requestsPerMinute - 1,
    );
  });
});
