import { entitlementsByUserType } from '@/lib/ai/entitlements';
import { expect, test } from '../fixtures';

const regularMathEntitlements = entitlementsByUserType.regular.math;

test.describe.serial('/api/math-agent', () => {
  test('uses stored overrides and analytical defaults when invoking math agent', async ({
    adaContext,
  }) => {
    const updateResponse = await adaContext.request.post('/api/llm-config', {
      data: {
        baseUrl: 'https://math-user/api',
        model: 'math-user-model',
        mode: 'analytical',
        apiKey: 'sk-math-987654321',
      },
    });

    expect(updateResponse.status()).toBe(200);

    const response = await adaContext.request.post('/api/math-agent', {
      data: {
        prompt: '2 + 3 * 4',
      },
    });

    expect(response.status()).toBe(200);
    const body = await response.json();

    expect(body.result.answer).toBe(14);
    expect(body.config.baseUrl).toBe('https://math-user/api');
    expect(body.config.model).toBe('math-user-model');
    expect(body.config.mode).toBe('analytical');
    expect(body.config.temperature).toBe(0);
    expect(body.config.hasKey).toBe(true);
    expect(body.config.keySource).toBe('user');
  });

  test('enforces per-user and per-session rate limits for math agent requests', async ({
    curieContext,
  }) => {
    for (
      let attempt = 0;
      attempt < regularMathEntitlements.sessionRequestsPerMinute;
      attempt += 1
    ) {
      const response = await curieContext.request.post('/api/math-agent', {
        data: {
          prompt: `1 + ${attempt}`,
        },
      });

      expect(response.status()).toBe(200);
    }

    const blocked = await curieContext.request.post('/api/math-agent', {
      data: {
        prompt: '1 + 999',
      },
    });

    expect(blocked.status()).toBe(429);
    const blockedBody = await blocked.json();
    expect(blockedBody.code).toBe('rate_limit:math');
  });
});
