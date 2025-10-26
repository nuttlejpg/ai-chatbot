import {
  DEFAULT_BASE_URL,
  DEFAULT_MODE,
  DEFAULT_MODEL,
  DEFAULT_TEMPERATURE,
  DEFAULT_MAX_TOKENS,
  DEFAULT_SEED,
} from './environment';
import type {
  MathConfigInput,
  MathMode,
  ResolvedMathConfig,
  TemperatureSource,
  ValueSource,
} from './types';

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
  requestValue: T | null | undefined,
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

  if (isDefined(requestValue)) {
    value = requestValue as T;
    source = 'request';
  }

  return { value, source };
}

function extractTemperature(
  env: MathConfigInput,
  user: MathConfigInput,
  overrides: MathConfigInput,
  mode: MathMode,
): { value: number; source: TemperatureSource } {
  const resolution = resolveValue<number>(
    DEFAULT_TEMPERATURE,
    env.temperature ?? null,
    user.temperature ?? null,
    overrides.temperature ?? null,
  );

  let { value, source } = resolution;

  if (mode === 'analytical' && source !== 'request' && source !== 'user') {
    value = 0;
    source = 'derived';
  }

  return { value, source };
}

export function resolveMathConfig({
  env,
  user = {},
  overrides = {},
}: {
  env: MathConfigInput;
  user?: MathConfigInput;
  overrides?: MathConfigInput;
}): ResolvedMathConfig {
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

  const modeResolution = resolveValue<MathMode>(
    DEFAULT_MODE,
    env.mode ?? null,
    user.mode ?? null,
    overrides.mode ?? null,
  );

  const temperatureResolution = extractTemperature(
    env,
    user,
    overrides,
    modeResolution.value,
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

  const keyResolution = resolveValue<string | null>(
    null,
    env.apiKey ?? null,
    user.apiKey ?? null,
    overrides.apiKey ?? null,
  );

  const keySource: ValueSource | 'none' = keyResolution.value
    ? keyResolution.source === 'default'
      ? 'env'
      : keyResolution.source
    : 'none';

  const apiKey = keyResolution.value ?? null;

  return {
    baseUrl: baseUrlResolution.value,
    model: modelResolution.value,
    mode: modeResolution.value,
    temperature: temperatureResolution.value,
    maxTokens: maxTokensResolution.value,
    seed: seedResolution.value,
    apiKey,
    keySource,
    sources: {
      baseUrl: baseUrlResolution.source,
      model: modelResolution.source,
      mode: modeResolution.source,
      temperature: temperatureResolution.source,
      maxTokens: maxTokensResolution.source,
      seed: seedResolution.source,
    },
  };
}
