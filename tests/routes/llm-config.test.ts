import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '../fixtures';

async function startMockProvider(handler: Parameters<typeof http.createServer>[0]) {
  const server = http.createServer(handler);

  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;

  return {
    baseUrl,
    close: async () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      }),
  };
}

test.describe.serial('/api/llm-config', () => {
  test('persists overrides, masks sensitive fields, and exposes resolved state', async ({
    adaContext,
  }) => {
    const postResponse = await adaContext.request.post('/api/llm-config', {
      data: {
        baseUrl: 'https://override.provider.example/v1',
        model: 'gpt-test-mini',
        apiKey: 'sk-test-1234567890',
        temperature: 0.4,
        maxTokens: 8192,
        seed: 42,
      },
    });

    expect(postResponse.status()).toBe(200);
    const postBody = await postResponse.json();

    expect(postBody.user.baseUrl).toBe('https://override.provider.example/v1');
    expect(postBody.user.hasKey).toBe(true);
    expect(postBody.user.keyPreview).toContain('•');
    expect(postBody.user.createdAt).not.toBeNull();
    expect(postBody.user.updatedAt).not.toBeNull();
    expect(postBody.resolved.baseUrl).toBe('https://override.provider.example/v1');
    expect(postBody.resolved.keySource).toBe('user');
    expect(postBody.resolved.hasKey).toBe(true);

    const getResponse = await adaContext.request.get('/api/llm-config');
    expect(getResponse.status()).toBe(200);

    const getBody = await getResponse.json();
    expect(getBody.user.model).toBe('gpt-test-mini');
    expect(getBody.user.maxTokens).toBe(8192);
    expect(getBody.user.seed).toBe(42);
    expect(getBody.user.hasKey).toBe(true);
    expect(getBody.resolved.keySource).toBe('user');
    expect(getBody.resolved.hasKey).toBe(true);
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
    expect(invalidBody.code).toBe('bad_request:llm-config');

    const server = await startMockProvider((req, res) => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.setHeader('Content-Type', 'application/json');
        res.writeHead(200);
        res.end(JSON.stringify({ data: [] }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    try {
      const validResponse = await adaContext.request.post(
        '/api/llm-config/test',
        {
          data: {
            baseUrl: server.baseUrl,
            model: 'gpt-preview-mini',
            apiKey: 'sk-preview-7890',
            temperature: 0.5,
          },
        },
      );

      expect(validResponse.status()).toBe(200);
      const validBody = await validResponse.json();
      expect(validBody.status).toBe(200);
      expect(validBody.resolved.baseUrl).toBe(server.baseUrl);
      expect(validBody.resolved.model).toBe('gpt-preview-mini');
      expect(validBody.resolved.temperature).toBe(0.5);
      expect(validBody.resolved.hasKey).toBe(true);
      expect(validBody.resolved.keySource).toBe('request');
    } finally {
      await server.close();
    }
  });
});
