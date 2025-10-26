import { decryptSecret, encryptSecret, maskSecret } from './encryption';
import { getEnvironmentConfig } from './environment';
import { resolveMathConfig } from './resolver';
import {
  clearStoredMathConfig,
  getStoredMathConfig,
  upsertStoredMathConfig,
} from './store';
import type {
  MathConfigInput,
  MathConfigPreview,
  MathConfigResponse,
  MathMode,
  ResolvedMathConfig,
  ResolvedMathConfigPublic,
  StoredMathConfig,
} from './types';

function sanitizeStringInput(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function sanitizeMode(value: MathMode | string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  const normalised = typeof value === 'string' ? value.trim().toLowerCase() : value;

  if (normalised === 'default') return 'default';
  if (normalised === 'analytical') return 'analytical';

  return null;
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

function sanitizeMaxTokens(value: number | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (Number.isNaN(value) || !Number.isFinite(value)) {
    return null;
  }

  if (!Number.isInteger(value) || value <= 0) {
    return null;
  }

  return value;
}

function sanitizeSeed(value: number | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (Number.isNaN(value) || !Number.isFinite(value)) {
    return null;
  }

  if (!Number.isInteger(value)) {
    return null;
  }

  return value;
}

function buildEmptyPreview(): MathConfigPreview {
  return {
    baseUrl: null,
    model: null,
    mode: null,
    temperature: null,
    maxTokens: null,
    seed: null,
    hasKey: false,
    keyPreview: null,
  };
}

function getUserSnapshot(userId: string) {
  const stored = getStoredMathConfig(userId);

  if (!stored) {
    const config: MathConfigInput = {};
    return {
      config,
      preview: buildEmptyPreview(),
      stored: null,
    };
  }

  let apiKey: string | null = null;

  if (stored.encryptedKey) {
    try {
      apiKey = decryptSecret(stored.encryptedKey);
    } catch (error) {
      apiKey = null;
    }
  }

  const preview: MathConfigPreview = {
    baseUrl: stored.baseUrl ?? null,
    model: stored.model ?? null,
    mode: stored.mode ?? null,
    temperature: stored.temperature ?? null,
    maxTokens: stored.maxTokens ?? null,
    seed: stored.seed ?? null,
    hasKey: Boolean(stored.encryptedKey),
    keyPreview:
      stored.keyPreview ?? (apiKey ? maskSecret(apiKey) : null),
  };

  const config: MathConfigInput = {
    baseUrl: stored.baseUrl ?? null,
    model: stored.model ?? null,
    mode: stored.mode ?? null,
    temperature: stored.temperature ?? null,
    maxTokens: stored.maxTokens ?? null,
    seed: stored.seed ?? null,
    apiKey,
  };

  return { config, preview, stored };
}

function toPublic(resolved: ResolvedMathConfig): ResolvedMathConfigPublic {
  return {
    baseUrl: resolved.baseUrl,
    model: resolved.model,
    mode: resolved.mode,
    temperature: resolved.temperature,
    maxTokens: resolved.maxTokens,
    seed: resolved.seed,
    hasKey: Boolean(resolved.apiKey),
    keySource: resolved.keySource,
    sources: resolved.sources,
  };
}

function hasStoredValues(config: StoredMathConfig) {
  if (!config) return false;

  const hasString = (value?: string | null) =>
    value !== undefined && value !== null && value.trim().length > 0;

  const hasNumber = (value?: number | null) =>
    value !== undefined && value !== null;

  return (
    hasString(config.baseUrl) ||
    hasString(config.model) ||
    hasString(config.mode ?? null) ||
    hasNumber(config.temperature) ||
    hasNumber(config.maxTokens) ||
    hasNumber(config.seed) ||
    Boolean(config.encryptedKey)
  );
}

export function getMathConfigState(userId: string): MathConfigResponse {
  const environment = getEnvironmentConfig();
  const user = getUserSnapshot(userId);

  const resolved = resolveMathConfig({
    env: environment.config,
    user: user.config,
  });

  return {
    environment: environment.preview,
    user: user.preview,
    resolved: toPublic(resolved),
  };
}

export function updateMathConfig(
  userId: string,
  updates: MathConfigInput,
): MathConfigResponse {
  const stringUpdates: Partial<StoredMathConfig> = {};

  const baseUrl = sanitizeStringInput(updates.baseUrl);
  if (baseUrl !== undefined) {
    stringUpdates.baseUrl = baseUrl;
  }

  const model = sanitizeStringInput(updates.model);
  if (model !== undefined) {
    stringUpdates.model = model;
  }

  const mode = sanitizeMode(updates.mode);
  if (mode !== undefined) {
    stringUpdates.mode = mode;
  }

  const temperature = sanitizeTemperature(updates.temperature);
  if (temperature !== undefined) {
    stringUpdates.temperature = temperature;
  }

  const maxTokens = sanitizeMaxTokens(updates.maxTokens);
  if (maxTokens !== undefined) {
    stringUpdates.maxTokens = maxTokens;
  }

  const seedValue = sanitizeSeed(updates.seed);
  if (seedValue !== undefined) {
    stringUpdates.seed = seedValue;
  }

  if (updates.apiKey !== undefined) {
    const apiKey = sanitizeStringInput(updates.apiKey);

    if (!apiKey) {
      stringUpdates.encryptedKey = null;
      stringUpdates.keyPreview = null;
    } else {
      const encryptedKey = encryptSecret(apiKey);
      stringUpdates.encryptedKey = encryptedKey;
      stringUpdates.keyPreview = maskSecret(apiKey);
    }
  }

  const stored = upsertStoredMathConfig(userId, stringUpdates);

  if (!hasStoredValues(stored)) {
    clearStoredMathConfig(userId);
  }

  return getMathConfigState(userId);
}

export function testMathConfig(
  userId: string,
  overrides: MathConfigInput,
): { resolved: ResolvedMathConfigPublic } {
  const environment = getEnvironmentConfig();
  const user = getUserSnapshot(userId);

  const resolved = resolveMathConfig({
    env: environment.config,
    user: user.config,
    overrides,
  });

  return { resolved: toPublic(resolved) };
}

export function resolveMathAgentConfig(
  userId: string,
  overrides?: MathConfigInput,
): ResolvedMathConfig {
  const environment = getEnvironmentConfig();
  const user = getUserSnapshot(userId);

  return resolveMathConfig({
    env: environment.config,
    user: user.config,
    overrides,
  });
}

export function clearMathConfig(userId: string) {
  clearStoredMathConfig(userId);
}
