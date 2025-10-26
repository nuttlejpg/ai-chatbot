import { maskSecret } from './encryption';
import type { LlmConfigInput } from './types';

export const DEFAULT_PROVIDER = 'openai';
export const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_MODEL = 'gpt-4o-mini';
export const DEFAULT_TEMPERATURE = 0.7;
export const DEFAULT_MAX_TOKENS: number | null = null;
export const DEFAULT_SEED: number | null = null;

function sanitizeString(value: string | null | undefined) {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function parseTemperature(value: string | null | undefined) {
  const sanitized = sanitizeString(value);
  if (!sanitized) return null;

  const parsed = Number.parseFloat(sanitized);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return null;
  }

  if (parsed < 0 || parsed > 2) {
    return null;
  }

  return parsed;
}

function parsePositiveInteger(
  value: string | null | undefined,
  { allowZero = false }: { allowZero?: boolean } = {},
) {
  const sanitized = sanitizeString(value);
  if (!sanitized) return null;

  const parsed = Number.parseInt(sanitized, 10);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return null;
  }

  if (!Number.isInteger(parsed)) {
    return null;
  }

  if (parsed < 0 || (!allowZero && parsed === 0)) {
    return null;
  }

  return parsed;
}

export function getEnvironmentLlmConfig() {
  const baseUrl = sanitizeString(process.env.OPENAI_BASE_URL ?? null);
  const model = sanitizeString(process.env.OPENAI_MODEL ?? null);
  const temperature = parseTemperature(process.env.OPENAI_TEMPERATURE ?? null);
  const maxTokens = parsePositiveInteger(process.env.OPENAI_MAX_TOKENS ?? null);
  const seed = parsePositiveInteger(process.env.OPENAI_SEED ?? null, {
    allowZero: true,
  });
  const apiKey = sanitizeString(process.env.OPENAI_API_KEY ?? null);

  const config: LlmConfigInput = {
    baseUrl,
    model,
    temperature,
    maxTokens,
    seed,
    apiKey,
  };

  return {
    provider: DEFAULT_PROVIDER,
    config,
    preview: {
      provider: DEFAULT_PROVIDER,
      baseUrl,
      model,
      temperature,
      maxTokens,
      seed,
      hasKey: Boolean(apiKey),
      keyPreview: apiKey ? maskSecret(apiKey) : null,
    },
  };
}
