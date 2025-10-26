import { maskSecret } from './encryption';
import type { MathConfigInput, MathConfigPreview, MathMode } from './types';

export const DEFAULT_BASE_URL = 'https://math-agent.local/api';
export const DEFAULT_MODEL = 'math-basic';
export const DEFAULT_TEMPERATURE = 0.2;
export const DEFAULT_MODE: MathMode = 'default';
export const DEFAULT_MAX_TOKENS: number | null = null;
export const DEFAULT_SEED: number | null = null;

function sanitize(value: string | null | undefined) {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function parseMode(value: string | null | undefined): MathMode | null {
  const sanitized = sanitize(value);

  if (!sanitized) {
    return null;
  }

  if (sanitized.toLowerCase() === 'analytical') {
    return 'analytical';
  }

  if (sanitized.toLowerCase() === 'default') {
    return 'default';
  }

  return null;
}

function parseTemperature(value: string | null | undefined) {
  const sanitized = sanitize(value);

  if (!sanitized) {
    return null;
  }

  const parsed = Number.parseFloat(sanitized);

  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return null;
  }

  if (parsed < 0 || parsed > 2) {
    return null;
  }

  return parsed;
}

function parsePositiveInteger(value: string | null | undefined) {
  const sanitized = sanitize(value);

  if (!sanitized) {
    return null;
  }

  const parsed = Number.parseInt(sanitized, 10);

  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return null;
  }

  if (parsed <= 0) {
    return null;
  }

  return parsed;
}

function parseSeed(value: string | null | undefined) {
  const sanitized = sanitize(value);

  if (!sanitized) {
    return null;
  }

  const parsed = Number.parseInt(sanitized, 10);

  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return null;
  }

  return parsed;
}

export function getEnvironmentConfig() {
  const baseUrl = sanitize(
    process.env.OPENAI_BASE_URL ?? process.env.MATH_BASE_URL ?? null,
  );
  const model = sanitize(process.env.OPENAI_MODEL ?? process.env.MATH_MODEL ?? null);
  const mode = parseMode(process.env.OPENAI_MODE ?? process.env.MATH_MODE ?? null);
  const temperature = parseTemperature(
    process.env.OPENAI_TEMPERATURE ?? process.env.MATH_TEMPERATURE ?? null,
  );
  const maxTokens = parsePositiveInteger(
    process.env.OPENAI_MAX_TOKENS ?? process.env.MATH_MAX_TOKENS ?? null,
  );
  const seed = parseSeed(process.env.OPENAI_SEED ?? process.env.MATH_SEED ?? null);
  const apiKey = sanitize(process.env.OPENAI_API_KEY ?? process.env.MATH_API_KEY ?? null);

  const config: MathConfigInput = {
    baseUrl,
    model,
    mode,
    temperature,
    maxTokens,
    seed,
    apiKey,
  };

  const preview: MathConfigPreview = {
    baseUrl,
    model,
    mode,
    temperature,
    maxTokens,
    seed,
    hasKey: Boolean(apiKey),
    keyPreview: apiKey ? maskSecret(apiKey) : null,
  };

  return { config, preview };
}
