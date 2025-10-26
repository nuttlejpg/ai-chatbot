import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import {
  decryptLlmSecret,
  encryptLlmSecret,
  maskSecret,
} from '@/lib/llm-config/encryption';
import {
  clearLlmConfig,
  resolveLlmConfigWithOverrides,
  updateLlmConfig,
} from '@/lib/llm-config/service';

const testUserId = 'llm-config-test-user';

const originalEnv = {
  LLM_SECRET_KEY: process.env.LLM_SECRET_KEY,
  MATH_SECRET_KEY: process.env.MATH_SECRET_KEY,
  OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
  OPENAI_MODEL: process.env.OPENAI_MODEL,
  OPENAI_TEMPERATURE: process.env.OPENAI_TEMPERATURE,
  OPENAI_MAX_TOKENS: process.env.OPENAI_MAX_TOKENS,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
};

beforeEach(() => {
  process.env.LLM_SECRET_KEY = 'vitest-llm-secret-key';
  delete process.env.MATH_SECRET_KEY;
  process.env.OPENAI_BASE_URL = 'https://env.openai.fake/v1';
  process.env.OPENAI_MODEL = 'env-model';
  process.env.OPENAI_TEMPERATURE = '0.65';
  process.env.OPENAI_MAX_TOKENS = '16000';
  process.env.OPENAI_API_KEY = 'sk-env-0000';
  clearLlmConfig(testUserId);
});

afterEach(() => {
  clearLlmConfig(testUserId);
  process.env.LLM_SECRET_KEY = originalEnv.LLM_SECRET_KEY;
  process.env.MATH_SECRET_KEY = originalEnv.MATH_SECRET_KEY;
  if (originalEnv.OPENAI_BASE_URL === undefined) {
    delete process.env.OPENAI_BASE_URL;
  } else {
    process.env.OPENAI_BASE_URL = originalEnv.OPENAI_BASE_URL;
  }

  if (originalEnv.OPENAI_MODEL === undefined) {
    delete process.env.OPENAI_MODEL;
  } else {
    process.env.OPENAI_MODEL = originalEnv.OPENAI_MODEL;
  }

  if (originalEnv.OPENAI_TEMPERATURE === undefined) {
    delete process.env.OPENAI_TEMPERATURE;
  } else {
    process.env.OPENAI_TEMPERATURE = originalEnv.OPENAI_TEMPERATURE;
  }

  if (originalEnv.OPENAI_MAX_TOKENS === undefined) {
    delete process.env.OPENAI_MAX_TOKENS;
  } else {
    process.env.OPENAI_MAX_TOKENS = originalEnv.OPENAI_MAX_TOKENS;
  }

  if (originalEnv.OPENAI_API_KEY === undefined) {
    delete process.env.OPENAI_API_KEY;
  } else {
    process.env.OPENAI_API_KEY = originalEnv.OPENAI_API_KEY;
  }
});

describe('llm config encryption helpers', () => {
  it('encrypts and decrypts secrets while providing masked previews', () => {
    const secret = 'sk-test-123456789';
    const encrypted = encryptLlmSecret(secret);

    expect(encrypted).not.toEqual(secret);
    expect(decryptLlmSecret(encrypted)).toEqual(secret);

    const masked = maskSecret(secret);
    expect(masked.startsWith(secret.slice(0, 4))).toBe(true);
    expect(masked.endsWith(secret.slice(-4))).toBe(true);
    expect(masked).toContain('•');
  });
});

describe('llm config resolver', () => {
  it('prioritises request overrides over user and environment configuration', () => {
    updateLlmConfig(testUserId, {
      baseUrl: 'https://user.openai.fake/v1',
      model: 'user-model',
      apiKey: 'sk-user-1111',
      temperature: 0.4,
    });

    const { resolved, public: resolvedPublic } = resolveLlmConfigWithOverrides(
      testUserId,
      {
        baseUrl: 'https://request.openai.fake/v1',
        model: 'request-model',
      },
    );

    expect(resolved.baseUrl).toEqual('https://request.openai.fake/v1');
    expect(resolved.model).toEqual('request-model');
    expect(resolved.sources.baseUrl).toEqual('request');
    expect(resolved.sources.model).toEqual('request');
    expect(resolved.keySource).toEqual('user');
    expect(resolved.apiKey).toEqual('sk-user-1111');
    expect('apiKey' in resolvedPublic).toBe(false);
    expect(resolvedPublic.keySource).toEqual('user');
  });

  it('falls back to environment defaults when user overrides are cleared', () => {
    updateLlmConfig(testUserId, {
      baseUrl: 'https://user.openai.fake/v1',
      model: 'user-model',
      apiKey: 'sk-user-1111',
    });

    updateLlmConfig(testUserId, {
      baseUrl: null,
      model: null,
      apiKey: '',
    });

    const { resolved } = resolveLlmConfigWithOverrides(testUserId);

    expect(resolved.baseUrl).toEqual('https://env.openai.fake/v1');
    expect(resolved.model).toEqual('env-model');
    expect(resolved.keySource).toEqual('env');
  });
});
