import { maskSecret } from './encryption';
import type { MathConfigInput, MathConfigPreview, MathMode } from './types';

export const DEFAULT_BASE_URL = 'https://math-agent.local/api';
export const DEFAULT_MODEL = 'math-basic';
export const DEFAULT_TEMPERATURE = 0.2;
export const DEFAULT_MODE: MathMode = 'default';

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

export function getEnvironmentConfig() {
  const baseUrl = sanitize(process.env.MATH_BASE_URL ?? null);
  const model = sanitize(process.env.MATH_MODEL ?? null);
  const mode = parseMode(process.env.MATH_MODE ?? null);
  const temperature = parseTemperature(process.env.MATH_TEMPERATURE ?? null);
  const apiKey = sanitize(process.env.MATH_API_KEY ?? null);

  const config: MathConfigInput = {
    baseUrl,
    model,
    mode,
    temperature,
    apiKey,
  };

  const preview: MathConfigPreview = {
    baseUrl,
    model,
    mode,
    temperature,
    hasKey: Boolean(apiKey),
    keyPreview: apiKey ? maskSecret(apiKey) : null,
  };

  return { config, preview };
}

const truthyFlagValues = new Set(['1', 'true', 'on', 'yes']);

export function isMathSessionsEnabled(): boolean {
  const flag = process.env.MATH_SESSIONS_ENABLED;

  if (!flag) {
    return true;
  }

  return truthyFlagValues.has(flag.toLowerCase());
}
