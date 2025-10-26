import { expect, test } from '../fixtures';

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

  test('enforces per-minute rate limits for math agent requests', async ({
    curieContext,
  }) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const response = await curieContext.request.post('/api/math-agent', {
        data: {
          prompt: `1 + ${attempt}`,
        },
      });

      expect(response.status()).toBe(200);
    }

    const blocked = await curieContext.request.post('/api/math-agent', {
      data: {
        prompt: '1 + 41',
      },
    });

    expect(blocked.status()).toBe(429);
    const blockedBody = await blocked.json();
    expect(blockedBody.code).toBe('rate_limit:math');
  });

  test('blocks analytical mode when verification fails', async ({ adaContext }) => {
    const modeResponse = await adaContext.request.post('/api/llm-config', {
      data: {
        mode: 'analytical',
      },
    });

    expect(modeResponse.status()).toBe(200);

    const failingStep = {
      id: 'algebra-fail',
      type: 'algebra' as const,
      description: 'Invalid algebra simplification',
      expression: 'x + 2',
      expected: 'x + 3',
      constraints: [{ name: 'x', type: 'integer' as const, min: 0, max: 1 }],
    };

    const response = await adaContext.request.post('/api/math-agent', {
      data: {
        prompt: '2 + 2',
        contextId: 'blocked-context',
        steps: [failingStep],
      },
    });

    expect(response.status()).toBe(422);
    const body = await response.json();
    expect(body.code).toBe('verification_failed');
    expect(body.verification.blocked).toBe(true);
    expect(body.verification.steps[0].status).toBe('failed');
  });

  test('marks exploratory verification failures as uncertain', async ({ curieContext }) => {
    const failingStep = {
      id: 'exploratory-fail',
      type: 'algebra' as const,
      description: 'Exploratory mismatch',
      expression: 'x + 1',
      expected: 'x + 2',
      constraints: [{ name: 'x', type: 'integer' as const, min: 0, max: 2 }],
    };

    const response = await curieContext.request.post('/api/math-agent', {
      data: {
        prompt: '3 + 5',
        steps: [failingStep],
      },
    });

    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.verification.blocked).toBe(false);
    expect(body.verification.steps[0].status).toBe('uncertain');
  });

  test('recomputes verification runs on demand', async ({ curieContext }) => {
    const passingStep = {
      id: 'recompute-pass',
      type: 'algebra' as const,
      description: 'Valid equivalence',
      expression: 'x + 2',
      expected: 'x + 2',
      constraints: [{ name: 'x', type: 'integer' as const, min: 0, max: 3 }],
    };

    const initial = await curieContext.request.post('/api/math-agent', {
      data: {
        prompt: '4 + 4',
        steps: [passingStep],
      },
    });

    expect(initial.status()).toBe(200);
    const initialBody = await initial.json();
    const initialRunId: string = initialBody.verification.id;

    const recomputed = await curieContext.request.post('/api/math-agent/verify', {
      data: {
        runId: initialRunId,
      },
    });

    expect(recomputed.status()).toBe(200);
    const recomputedBody = await recomputed.json();
    expect(recomputedBody.verification.id).not.toBe(initialRunId);
    expect(recomputedBody.verification.steps[0].status).toBe('passed');

    const adHoc = await curieContext.request.post('/api/math-agent/verify', {
      data: {
        persist: false,
        steps: [
          {
            id: 'adhoc',
            type: 'logic',
            description: 'De Morgan validation',
            expression: '!(p && q)',
            expected: '!p || !q',
            constraints: [
              { name: 'p', type: 'boolean' as const },
              { name: 'q', type: 'boolean' as const },
            ],
          },
        ],
      },
    });

    expect(adHoc.status()).toBe(200);
    const adHocBody = await adHoc.json();
    expect(adHocBody.verification.steps[0].status).toBe('passed');
  });
});
