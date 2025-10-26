import { createMathjsCasAdapter } from './mathjs-adapter';
import { createSympyCasAdapter } from './sympy-adapter';
import type { CasAdapter, CasAdapterResolution, CasExecutionOptions } from './types';

export type { CasAdapter } from './types';
export type {
  CasEvaluateResult,
  CasEvaluationOptions,
  CasExecutionOptions,
  CasHealth,
  CasRandomSampleOptions,
  CasRandomSampleResult,
} from './types';
export { CasAdapterError } from './types';

interface ResolveCasAdapterOptions extends CasExecutionOptions {
  preferExternal?: boolean;
  sympyUrl?: string | null;
  cacheTtlMs?: number;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
}

interface CachedResolution {
  key: string;
  expiresAt: number;
  resolution: CasAdapterResolution;
}

const DEFAULT_CACHE_TTL_MS = 60_000;

const mathjsAdapter = createMathjsCasAdapter();
let cachedResolution: CachedResolution | null = null;

function buildCacheKey(url: string | null, preferExternal: boolean) {
  return `${preferExternal ? 'prefer' : 'local'}::${url ?? ''}`;
}

function shouldReuseCache(
  cache: CachedResolution | null,
  key: string,
  now: number,
): cache is CachedResolution {
  if (!cache) return false;
  if (cache.key !== key) return false;
  return cache.expiresAt > now;
}

export function getDefaultCasAdapter(): CasAdapter {
  return mathjsAdapter;
}

export function clearCasAdapterCache() {
  cachedResolution = null;
}

export async function resolveCasAdapter(
  options: ResolveCasAdapterOptions = {},
): Promise<CasAdapterResolution> {
  const preferExternal = options.preferExternal ?? true;
  const sympyUrlRaw = options.sympyUrl ?? process.env.MATH_CAS_URL ?? null;
  const sympyUrlCandidate = sympyUrlRaw?.trim();
  const sympyUrl = sympyUrlCandidate && sympyUrlCandidate.length > 0 ? sympyUrlCandidate : null;

  const key = buildCacheKey(sympyUrl, preferExternal);
  const now = Date.now();
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  if (!options.forceRefresh && shouldReuseCache(cachedResolution, key, now)) {
    return cachedResolution!.resolution;
  }

  const fallback = mathjsAdapter;

  if (!preferExternal || !sympyUrl) {
    const resolution: CasAdapterResolution = {
      adapter: fallback,
      fallback: undefined,
      source: fallback.id,
      degraded: false,
    };

    cachedResolution = {
      key,
      expiresAt: now + cacheTtlMs,
      resolution,
    };

    return resolution;
  }

  const sympyAdapter = createSympyCasAdapter({
    baseUrl: sympyUrl,
    fetchImpl: options.fetchImpl,
  });

  try {
    const health = await sympyAdapter.healthCheck({
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });

    if (!health.ok) {
      const resolution: CasAdapterResolution = {
        adapter: fallback,
        fallback: sympyAdapter,
        source: fallback.id,
        degraded: true,
        health,
      };

      cachedResolution = {
        key,
        expiresAt: now + cacheTtlMs,
        resolution,
      };

      return resolution;
    }

    const resolution: CasAdapterResolution = {
      adapter: sympyAdapter,
      fallback,
      source: sympyAdapter.id,
      degraded: false,
      health,
    };

    cachedResolution = {
      key,
      expiresAt: now + cacheTtlMs,
      resolution,
    };

    return resolution;
  } catch (error) {
    const resolution: CasAdapterResolution = {
      adapter: fallback,
      fallback: sympyAdapter,
      source: fallback.id,
      degraded: true,
      failure: error instanceof Error ? error : new Error(String(error)),
    };

    cachedResolution = {
      key,
      expiresAt: now + cacheTtlMs,
      resolution,
    };

    return resolution;
  }
}
