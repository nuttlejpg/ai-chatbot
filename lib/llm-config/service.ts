import 'server-only';

import {
  DEFAULT_BASE_URL,
  DEFAULT_MAX_TOKENS,
  DEFAULT_MODEL,
  DEFAULT_PROVIDER,
  DEFAULT_SEED,
  DEFAULT_TEMPERATURE,
  getEnvironmentLlmConfig,
} from './environment';
import {
  decryptLlmSecret,
  encryptLlmSecret,
  hasLlmEncryptionKey,
  maskSecret,
} from './encryption';
import {
  clearStoredLlmConfig,
  getStoredLlmConfig,
  upsertStoredLlmConfig,
} from './storage';
import type {
  LlmConfigInput,
  LlmConfigPreview,
  LlmConfigState,
  ResolvedLlmConfig,
  ResolvedLlmConfigPublic,
  StoredLlmConfig,
  ValueSource,
  KeySource,
} from './types';

function hasOwnProperty<T extends object, K extends PropertyKey>(
  object: T,
  key: K,
): object is T & Record<K, unknown> {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function sanitizeStringInput(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function sanitizeTemperature(value: number | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (Number.isNaN(value) || !Number.isFinite(value)) {
    return null;
  }

  if (value < 0 || value > 2) {
    return null;
  }

  return value;
}

function sanitizePositiveInteger(
  value: number | null | undefined,
  { allowZero = false }: { allowZero?: boolean } = {},
) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (!Number.isFinite(value)) {
    return null;
  }

  if (!Number.isInteger(value)) {
    return null;
  }

  if (value < 0 || (!allowZero && value === 0)) {
    return null;
  }

  return value;
}

function sanitizeInput(input: LlmConfigInput) {
  const sanitized: LlmConfigInput = {};

  if (hasOwnProperty(input, 'baseUrl')) {
    sanitized.baseUrl = sanitizeStringInput(input.baseUrl ?? undefined);
  }

  if (hasOwnProperty(input, 'model')) {
    sanitized.model = sanitizeStringInput(input.model ?? undefined);
  }

  if (hasOwnProperty(input, 'temperature')) {
    sanitized.temperature = sanitizeTemperature(input.temperature ?? undefined);
  }

  if (hasOwnProperty(input, 'maxTokens')) {
    sanitized.maxTokens = sanitizePositiveInteger(input.maxTokens ?? undefined);
  }

  if (hasOwnProperty(input, 'seed')) {
    sanitized.seed = sanitizePositiveInteger(input.seed ?? undefined, {
      allowZero: true,
    });
  }

  if (hasOwnProperty(input, 'apiKey')) {
    sanitized.apiKey = sanitizeStringInput(input.apiKey ?? undefined);
  }

  return sanitized;
}

function buildEmptyPreview(): LlmConfigPreview {
  return {
    provider: DEFAULT_PROVIDER,
    baseUrl: null,
    model: null,
    temperature: null,
    maxTokens: null,
    seed: null,
    hasKey: false,
    keyPreview: null,
    createdAt: null,
    updatedAt: null,
  };
}

function hasStoredValues(config: StoredLlmConfig | null) {
  if (!config) return false;

  const hasString = (value?: string | null) =>
    value !== undefined && value !== null && value.trim().length > 0;

  const hasNumber = (value?: number | null) =>
    value !== undefined && value !== null;

  return (
    hasString(config.baseUrl ?? null) ||
    hasString(config.model ?? null) ||
    hasNumber(config.temperature) ||
    hasNumber(config.maxTokens) ||
    hasNumber(config.seed) ||
    Boolean(config.encryptedKey)
  );
}

function getUserSnapshot(userId: string) {
  const stored = getStoredLlmConfig(userId);

  if (!stored) {
    const config: LlmConfigInput = {};
    return {
      stored: null,
      config,
      preview: buildEmptyPreview(),
    };
  }

  let apiKey: string | null = null;

  if (stored.encryptedKey) {
    try {
      apiKey = decryptLlmSecret(stored.encryptedKey);
    } catch (error) {
      apiKey = null;
    }
  }

  const preview: LlmConfigPreview = {
    provider: DEFAULT_PROVIDER,
    baseUrl: stored.baseUrl ?? null,
    model: stored.model ?? null,
    temperature: stored.temperature ?? null,
    maxTokens: stored.maxTokens ?? null,
    seed: stored.seed ?? null,
    hasKey: Boolean(stored.encryptedKey),
    keyPreview:
      stored.keyPreview ?? (apiKey ? maskSecret(apiKey) : null),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };

  const config: LlmConfigInput = {
    baseUrl: stored.baseUrl ?? null,
    model: stored.model ?? null,
    temperature: stored.temperature ?? null,
    maxTokens: stored.maxTokens ?? null,
    seed: stored.seed ?? null,
    apiKey,
  };

  return { stored, config, preview };
}

function isDefined<T>(value: T | null | undefined): value is T {
  if (value === null || value === undefined) {
    return false;
  }

  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  return true;
}

function resolveValue<T>(
  defaultValue: T,
  envValue: T | null | undefined,
  userValue: T | null | undefined,
  overrideValue: T | null | undefined,
): { value: T; source: ValueSource } {
  let value = defaultValue;
  let source: ValueSource = 'default';

  if (isDefined(envValue)) {
    value = envValue as T;
    source = 'env';
  }

  if (isDefined(userValue)) {
    value = userValue as T;
    source = 'user';
  }

  if (isDefined(overrideValue)) {
    value = overrideValue as T;
    source = 'request';
  }

  return { value, source };
}

function resolveLlmConfig({
  provider,
  env,
  user = {},
  overrides = {},
}: {
  provider: string;
  env: LlmConfigInput;
  user?: LlmConfigInput;
  overrides?: LlmConfigInput;
}): ResolvedLlmConfig {
  const baseUrlResolution = resolveValue<string>(
    DEFAULT_BASE_URL,
    env.baseUrl ?? null,
    user.baseUrl ?? null,
    overrides.baseUrl ?? null,
  );

  const modelResolution = resolveValue<string>(
    DEFAULT_MODEL,
    env.model ?? null,
    user.model ?? null,
    overrides.model ?? null,
  );

  const temperatureResolution = resolveValue<number>(
    DEFAULT_TEMPERATURE,
    env.temperature ?? null,
    user.temperature ?? null,
    overrides.temperature ?? null,
  );

  const maxTokensResolution = resolveValue<number | null>(
    DEFAULT_MAX_TOKENS,
    env.maxTokens ?? null,
    user.maxTokens ?? null,
    overrides.maxTokens ?? null,
  );

  const seedResolution = resolveValue<number | null>(
    DEFAULT_SEED,
    env.seed ?? null,
    user.seed ?? null,
    overrides.seed ?? null,
  );

  let apiKey: string | null = null;
  let keySource: KeySource = 'none';

  if (hasOwnProperty(overrides, 'apiKey')) {
    apiKey = overrides.apiKey ?? null;
    keySource = apiKey ? 'request' : 'none';
  } else if (isDefined(user.apiKey)) {
    apiKey = user.apiKey as string;
    keySource = 'user';
  } else if (isDefined(env.apiKey)) {
    apiKey = env.apiKey as string;
    keySource = 'env';
  }

  return {
    provider,
    baseUrl: baseUrlResolution.value,
    model: modelResolution.value,
    temperature: temperatureResolution.value,
    maxTokens: maxTokensResolution.value,
    seed: seedResolution.value,
    apiKey,
    keySource,
    sources: {
      baseUrl: baseUrlResolution.source,
      model: modelResolution.source,
      temperature: temperatureResolution.source,
      maxTokens: maxTokensResolution.source,
      seed: seedResolution.source,
    },
  };
}

function toPublicResolved(resolved: ResolvedLlmConfig): ResolvedLlmConfigPublic {
  const { apiKey: _apiKey, ...rest } = resolved;
  return rest;
}

export function getLlmConfigState(userId: string): LlmConfigState {
  const environment = getEnvironmentLlmConfig();
  const user = getUserSnapshot(userId);

  const resolved = resolveLlmConfig({
    provider: environment.provider ?? DEFAULT_PROVIDER,
    env: environment.config,
    user: user.config,
  });

  return {
    user: user.preview,
    resolved: toPublicResolved(resolved),
  };
}

export function updateLlmConfig(
  userId: string,
  updates: LlmConfigInput,
): LlmConfigState {
  const sanitized = sanitizeInput(updates);
  const stringUpdates: Partial<StoredLlmConfig> = {};

  if (hasOwnProperty(sanitized, 'baseUrl')) {
    stringUpdates.baseUrl = sanitized.baseUrl ?? null;
  }

  if (hasOwnProperty(sanitized, 'model')) {
    stringUpdates.model = sanitized.model ?? null;
  }

  if (hasOwnProperty(sanitized, 'temperature')) {
    stringUpdates.temperature = sanitized.temperature ?? null;
  }

  if (hasOwnProperty(sanitized, 'maxTokens')) {
    stringUpdates.maxTokens = sanitized.maxTokens ?? null;
  }

  if (hasOwnProperty(sanitized, 'seed')) {
    stringUpdates.seed = sanitized.seed ?? null;
  }

  if (hasOwnProperty(sanitized, 'apiKey')) {
    if (!sanitized.apiKey) {
      stringUpdates.encryptedKey = null;
      stringUpdates.keyPreview = null;
    } else {
      if (!hasLlmEncryptionKey()) {
        throw new Error('LLM secret key is not configured');
      }

      const encryptedKey = encryptLlmSecret(sanitized.apiKey);
      stringUpdates.encryptedKey = encryptedKey;
      stringUpdates.keyPreview = maskSecret(sanitized.apiKey);
    }
  }

  const stored = upsertStoredLlmConfig(userId, stringUpdates);

  if (!hasStoredValues(stored)) {
    clearStoredLlmConfig(userId);
  }

  return getLlmConfigState(userId);
}

export function resolveLlmConfigWithOverrides(
  userId: string,
  overrides: LlmConfigInput = {},
): {
  resolved: ResolvedLlmConfig;
  public: ResolvedLlmConfigPublic;
} {
  const environment = getEnvironmentLlmConfig();
  const user = getUserSnapshot(userId);
  const sanitized = sanitizeInput(overrides);

  const resolved = resolveLlmConfig({
    provider: environment.provider ?? DEFAULT_PROVIDER,
    env: environment.config,
    user: user.config,
    overrides: sanitized,
  });

  return {
    resolved,
    public: toPublicResolved(resolved),
  };
}

export function clearLlmConfig(userId: string) {
  clearStoredLlmConfig(userId);
}
