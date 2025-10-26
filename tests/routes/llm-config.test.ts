import { expect, test } from '../fixtures';

test.describe.serial('/api/llm-config', () => {
  test('saves user overrides and returns masked values with hasKey flags', async ({
    adaContext,
  }) => {
    const updateResponse = await adaContext.request.post('/api/llm-config', {
      data: {
        baseUrl: 'https://user.math/api',
        model: 'user-model',
        mode: 'analytical',
        apiKey: 'sk-user-1234567890',
      },
    });

    expect(updateResponse.status()).toBe(200);

    const updateBody = await updateResponse.json();

    expect(updateBody.user.baseUrl).toBe('https://user.math/api');
    expect(updateBody.user.hasKey).toBe(true);
    expect(updateBody.user.keyPreview).toContain('•');
    expect(updateBody.resolved.mode).toBe('analytical');
    expect(updateBody.resolved.hasKey).toBe(true);

    const getResponse = await adaContext.request.get('/api/llm-config');
    expect(getResponse.status()).toBe(200);

    const body = await getResponse.json();
    expect(body.user.baseUrl).toBe('https://user.math/api');
    expect(body.user.keyPreview).toContain('•');
    expect(body.user.hasKey).toBe(true);
    expect(body.resolved.mode).toBe('analytical');
    expect(body.resolved.hasKey).toBe(true);
  });

  test('clears stored API keys when blank values are submitted', async ({
    adaContext,
  }) => {
    const clearResponse = await adaContext.request.post('/api/llm-config', {
      data: {
        apiKey: '',
      },
    });

    expect(clearResponse.status()).toBe(200);

    const getResponse = await adaContext.request.get('/api/llm-config');
    expect(getResponse.status()).toBe(200);

    const body = await getResponse.json();
    expect(body.user.hasKey).toBe(false);
    expect(body.user.keyPreview).toBeNull();
    expect(body.resolved.hasKey).toBe(false);
    expect(body.resolved.keySource).toBe('none');
  });

  test('validates overrides through the test endpoint', async ({ adaContext }) => {
    const invalidResponse = await adaContext.request.post(
      '/api/llm-config/test',
      {
        data: {
          baseUrl: 'not-a-valid-url',
        },
      },
    );

    expect(invalidResponse.status()).toBe(400);

    const invalidBody = await invalidResponse.json();
    expect(invalidBody.code).toBe('bad_request:config');

    const validResponse = await adaContext.request.post(
      '/api/llm-config/test',
      {
        data: {
          baseUrl: 'https://preview.math/api',
          model: 'preview-model',
          mode: 'default',
          temperature: 0.4,
        },
      },
    );

    expect(validResponse.status()).toBe(200);
    const validBody = await validResponse.json();
    expect(validBody.resolved.baseUrl).toBe('https://preview.math/api');
    expect(validBody.resolved.temperature).toBe(0.4);
    expect(validBody.resolved.mode).toBe('exploratory');
  });
});
