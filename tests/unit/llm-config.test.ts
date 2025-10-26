import { beforeEach, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskSecret } from '@/lib/math/encryption';
import { resolveMathConfig } from '@/lib/math/resolver';
import type { MathConfigInput } from '@/lib/math/types';

beforeEach(() => {
  process.env.MATH_SECRET_KEY = 'vitest-secret-key';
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
});
