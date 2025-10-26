import 'server-only';

import { ChatSDKError } from '@/lib/errors';
import { decryptSecret, maskSecret } from '@/lib/math/encryption';
import { getEnvironmentConfig } from '@/lib/math/environment';
import { resolveMathConfig } from '@/lib/math/resolver';
import { getStoredMathConfig, upsertStoredMathConfig } from '@/lib/math/store';
import type {
  MathConfigInput,
  MathMode,
  ResolvedMathConfig,
  StoredMathConfig,
} from '@/lib/math/types';

interface UserConfigSnapshot {
  config: MathConfigInput;
  stored: StoredMathConfig | null;
}

function getUserConfig(userId: string): UserConfigSnapshot {
  const stored = getStoredMathConfig(userId);

  if (!stored) {
    return { config: {}, stored: null };
  }

  let apiKey: string | null = null;

  if (stored.encryptedKey) {
    try {
      apiKey = decryptSecret(stored.encryptedKey);
    } catch (error) {
      apiKey = null;
    }
  }

  const config: MathConfigInput = {
    baseUrl: stored.baseUrl ?? null,
    model: stored.model ?? null,
    mode: stored.mode ?? null,
    temperature: stored.temperature ?? null,
    maxTokens: stored.maxTokens ?? null,
    seed: stored.seed ?? null,
    apiKey,
  };

  return { config, stored };
}

export interface ResolveLlmConfigOptions {
  userId: string;
  mode?: MathMode;
  override?: MathConfigInput;
}

export interface ResolvedLlmConfig
  extends Omit<ResolvedMathConfig, 'apiKey'> {
  provider: 'openai';
  apiKey: string;
}

export function resolveLlmConfig({
  userId,
  mode,
  override,
}: ResolveLlmConfigOptions): ResolvedLlmConfig {
  const environment = getEnvironmentConfig();
  const { config: userConfig, stored } = getUserConfig(userId);

  const overrides: MathConfigInput = {
    ...(override ?? {}),
  };

  if (mode && overrides.mode === undefined) {
    overrides.mode = mode;
  }

  const resolved = resolveMathConfig({
    env: environment.config,
    user: userConfig,
    overrides,
  });

  const apiKey = resolved.apiKey;

  if (!apiKey) {
    throw new ChatSDKError(
      'bad_request:math',
      'No OpenAI API key is configured for the math agent.',
    );
  }

  if (resolved.keySource === 'user' && stored) {
    upsertStoredMathConfig(userId, { lastUsedAt: new Date() });
  }

  const { apiKey: _ignored, ...rest } = resolved;

  return {
    provider: 'openai',
    ...rest,
    apiKey,
  };
}

export function maskForLogging(config: ResolvedLlmConfig) {
  return {
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    mode: config.mode,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    seed: config.seed,
    keySource: config.keySource,
    sources: config.sources,
    apiKey: maskSecret(config.apiKey),
  };
}
