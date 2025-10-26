import { beforeEach, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskSecret } from '@/lib/math/encryption';
import { resolveMathConfig } from '@/lib/math/resolver';
import { resolveLlmConfig, maskForLogging } from '@/lib/llm/resolver';
import {
  clearAllStoredMathConfig,
  getStoredMathConfig,
  upsertStoredMathConfig,
} from '@/lib/math/store';
import type { MathConfigInput } from '@/lib/math/types';

beforeEach(() => {
  process.env.MATH_SECRET_KEY = 'vitest-secret-key';
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_MODEL;
  delete process.env.OPENAI_MODE;
  delete process.env.OPENAI_TEMPERATURE;
  delete process.env.OPENAI_MAX_TOKENS;
  delete process.env.OPENAI_SEED;
});

afterEach(() => {
  clearAllStoredMathConfig();
});

describe('math encryption helpers', () => {
  it('encrypts and decrypts secrets while providing masked previews', () => {
    const secret = 'sk-test-123456789';
    const encrypted = encryptSecret(secret);

    expect(encrypted).not.toEqual(secret);
    expect(decryptSecret(encrypted)).toEqual(secret);

    const masked = maskSecret(secret);
    expect(masked.startsWith(secret.slice(0, 4))).toBe(true);
    expect(masked.endsWith(secret.slice(-4))).toBe(true);
    expect(masked).toContain('•');
  });
});

describe('math config resolver', () => {
  it('applies request overrides before user and environment configuration', () => {
    const env: MathConfigInput = {
      baseUrl: 'https://env.math/api',
      model: 'env-model',
      apiKey: 'env-key',
      mode: 'default',
      temperature: 0.7,
    };

    const user: MathConfigInput = {
      baseUrl: 'https://user.math/api',
      model: 'user-model',
      apiKey: 'user-key',
      mode: 'analytical',
    };

    const overrides: MathConfigInput = {
      baseUrl: 'https://request.math/api',
      model: 'request-model',
    };

    const resolved = resolveMathConfig({ env, user, overrides });

    expect(resolved.baseUrl).toEqual('https://request.math/api');
    expect(resolved.model).toEqual('request-model');
    expect(resolved.apiKey).toEqual('user-key');
    expect(resolved.keySource).toEqual('user');
  });

  it('forces analytical mode to set temperature to zero when not overridden', () => {
    const env: MathConfigInput = {
      baseUrl: 'https://env.math/api',
      model: 'env-model',
      temperature: 0.9,
      mode: 'default',
    };

    const user: MathConfigInput = {
      mode: 'analytical',
    };

    const resolved = resolveMathConfig({ env, user });

    expect(resolved.mode).toEqual('analytical');
    expect(resolved.temperature).toEqual(0);
    expect(resolved.sources.temperature).toEqual('derived');
  });

  it('respects explicit temperature overrides even in analytical mode', () => {
    const env: MathConfigInput = {
      baseUrl: 'https://env.math/api',
      model: 'env-model',
      temperature: 0.4,
      mode: 'default',
    };

    const user: MathConfigInput = {
      mode: 'analytical',
    };

    const overrides: MathConfigInput = {
      temperature: 0.5,
    };

    const resolved = resolveMathConfig({ env, user, overrides });

    expect(resolved.temperature).toEqual(0.5);
    expect(resolved.sources.temperature).toEqual('request');
  });

  it('resolves maxTokens and seed values with precedence order', () => {
    const env: MathConfigInput = {
      baseUrl: 'https://env.math/api',
      model: 'env-model',
      maxTokens: 1000,
      seed: 123,
    };

    const user: MathConfigInput = {
      maxTokens: 500,
    };

    const overrides: MathConfigInput = {
      seed: 999,
    };

    const resolved = resolveMathConfig({ env, user, overrides });

    expect(resolved.maxTokens).toEqual(500);
    expect(resolved.seed).toEqual(999);
    expect(resolved.sources.maxTokens).toEqual('user');
    expect(resolved.sources.seed).toEqual('request');
  });
});

describe('llm resolver', () => {
  it('merges overrides with precedence and updates lastUsedAt', () => {
    process.env.OPENAI_API_KEY = 'sk-env-123';
    process.env.OPENAI_BASE_URL = 'https://env.math/api';
    process.env.OPENAI_MODEL = 'env-model';
    process.env.OPENAI_TEMPERATURE = '0.6';

    const encrypted = encryptSecret('sk-user-987');

    upsertStoredMathConfig('user-123', {
      baseUrl: 'https://user.math/api',
      model: 'user-model',
      encryptedKey: encrypted,
      keyPreview: maskSecret('sk-user-987'),
    });

    const resolved = resolveLlmConfig({
      userId: 'user-123',
      mode: 'analytical',
      override: {
        baseUrl: 'https://request.math/api',
        model: 'request-model',
      },
    });

    expect(resolved.baseUrl).toEqual('https://request.math/api');
    expect(resolved.model).toEqual('request-model');
    expect(resolved.temperature).toEqual(0);
    expect(resolved.keySource).toEqual('user');
    expect(resolved.apiKey).toEqual('sk-user-987');

    const stored = getStoredMathConfig('user-123');
    expect(stored?.lastUsedAt instanceof Date).toBe(true);

    const telemetry = maskForLogging(resolved);
    expect(telemetry.apiKey).toContain('•');
    expect(telemetry.provider).toBe('openai');
  });

  it('throws when no usable api key is available', () => {
    expect(() =>
      resolveLlmConfig({
        userId: 'missing-user',
        mode: 'default',
      }),
    ).toThrow(/No OpenAI API key is configured/);
  });
});
