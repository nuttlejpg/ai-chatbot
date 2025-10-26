import {
  CasAdapterError,
  type CasAdapter,
  type CasEvaluateResult,
  type CasEvaluationOptions,
  type CasExecutionOptions,
  type CasRandomSampleOptions,
  type CasRandomSampleResult,
} from './types';
import { createAbortContext, predicateToExpression } from './utils';

const DEFAULT_TIMEOUT_MS = 4000;

interface SympyAdapterOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  defaultTimeoutMs?: number;
}

interface SympyResponse<T> {
  ok: boolean;
  result?: T;
  error?: { message?: string } | null;
  message?: string;
}

function ensureBaseUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString().replace(/\/+$/, '');
  } catch (error) {
    throw new CasAdapterError(
      'configure',
      `Invalid SymPy CAS base URL: ${raw}`,
      error,
    );
  }
}

function buildEndpoint(baseUrl: string, path: string) {
  const normalisedPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalisedPath}`;
}

function toEvaluateResult(payload: unknown): CasEvaluateResult {
  if (
    payload &&
    typeof payload === 'object' &&
    ('raw' in payload || 'numeric' in payload || 'formatted' in payload)
  ) {
    const record = payload as Record<string, unknown>;
    const raw = 'raw' in record ? record.raw : record.value ?? record.numeric;
    const numericCandidate =
      typeof record.numeric === 'number'
        ? record.numeric
        : typeof record.numeric === 'string'
          ? Number.parseFloat(record.numeric)
          : typeof raw === 'number'
            ? raw
            : null;
    const formatted =
      typeof record.formatted === 'string'
        ? record.formatted
        : typeof record.display === 'string'
          ? record.display
          : typeof raw === 'string'
            ? raw
            : null;

    const numeric = Number.isFinite(numericCandidate)
      ? (numericCandidate as number)
      : typeof raw === 'number'
        ? raw
        : typeof raw === 'string' && Number.isFinite(Number.parseFloat(raw))
          ? Number.parseFloat(raw)
          : null;

    return {
      raw,
      numeric,
      formatted,
    };
  }

  if (typeof payload === 'number') {
    return {
      raw: payload,
      numeric: Number.isFinite(payload) ? payload : null,
      formatted: Number.isFinite(payload) ? String(payload) : null,
    };
  }

  if (typeof payload === 'string') {
    const numeric = Number.parseFloat(payload);
    return {
      raw: payload,
      numeric: Number.isFinite(numeric) ? numeric : null,
      formatted: payload,
    };
  }

  return {
    raw: payload,
    numeric: null,
    formatted: payload === null || payload === undefined ? null : String(payload),
  };
}

async function parseJson(response: Response) {
  const text = await response.text();
  if (text.length === 0) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new CasAdapterError(
      'sympy-response',
      'Unable to parse SymPy CAS response as JSON',
      error,
    );
  }
}

async function request<T>(
  baseUrl: string,
  operation: string,
  body: Record<string, unknown>,
  options: Required<SympyAdapterOptions>,
  executionOptions?: CasExecutionOptions,
): Promise<T> {
  const timeoutMs = executionOptions?.timeoutMs ?? options.defaultTimeoutMs;
  const { signal, cleanup } = createAbortContext({
    signal: executionOptions?.signal,
    timeoutMs,
  });

  const endpoint = buildEndpoint(baseUrl, '/cas');

  try {
    const response = await options.fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-cas-operation': operation,
      },
      body: JSON.stringify({ operation, payload: body }),
      signal,
    });

    const data = (await parseJson(response)) as SympyResponse<T> | null;

    if (!response.ok) {
      const message = data?.error?.message ?? data?.message;
      throw new CasAdapterError(
        operation,
        message ?? `SymPy CAS responded with HTTP ${response.status}`,
      );
    }

    if (!data) {
      throw new CasAdapterError(
        operation,
        'SymPy CAS responded without a body',
      );
    }

    if (!data.ok) {
      throw new CasAdapterError(
        operation,
        data.error?.message ?? data.message ?? 'SymPy CAS returned an error',
      );
    }

    return data.result as T;
  } catch (error) {
    if (error instanceof CasAdapterError) {
      throw error;
    }

    throw new CasAdapterError(
      operation,
      'SymPy CAS request failed',
      error,
    );
  } finally {
    cleanup();
  }
}

function normaliseRandomSample(payload: unknown): CasRandomSampleResult {
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const values = Array.isArray(record.values)
      ? (record.values as unknown[]).map((value) => {
          if (typeof value === 'number') {
            return value;
          }

          if (typeof value === 'string') {
            const parsed = Number.parseFloat(value);
            if (Number.isFinite(parsed)) {
              return parsed;
            }
          }

          throw new CasAdapterError(
            'randomSample',
            'SymPy CAS returned a non-numeric sample value',
            value,
          );
        })
      : [];

    const attempts = Number.isFinite(record.attempts as number)
      ? Number(record.attempts)
      : values.length;

    const satisfied = Number.isFinite(record.satisfied as number)
      ? Number(record.satisfied)
      : values.length;

    return {
      values,
      attempts,
      satisfied,
    };
  }

  throw new CasAdapterError(
    'randomSample',
    'SymPy CAS returned an unexpected payload for random sampling',
    payload,
  );
}

function serialiseRandomSampleOptions(
  options?: CasRandomSampleOptions,
) {
  if (!options) return {};

  const predicates = (options.predicates ?? [])
    .map((predicate) => predicateToExpression(predicate))
    .filter((expression) => expression.length > 0);

  return {
    variable: options.variable,
    min: options.min,
    max: options.max,
    step: options.step,
    integer: options.integer,
    count: options.count,
    predicates,
    maxAttempts: options.maxAttempts,
  } satisfies Record<string, unknown>;
}

export function createSympyCasAdapter(
  inputOptions: SympyAdapterOptions,
): CasAdapter {
  const baseUrl = ensureBaseUrl(inputOptions.baseUrl);
  const options: Required<SympyAdapterOptions> = {
    baseUrl,
    fetchImpl: inputOptions.fetchImpl ?? fetch,
    defaultTimeoutMs: inputOptions.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS,
  };

  return {
    id: 'sympy',
    name: 'SymPy (Remote)',
    remote: true,
    async healthCheck(executionOptions) {
      const timeoutMs = executionOptions?.timeoutMs ?? options.defaultTimeoutMs;
      const { signal, cleanup } = createAbortContext({
        signal: executionOptions?.signal,
        timeoutMs,
      });

      const endpoint = buildEndpoint(baseUrl, '/health');
      const startedAt = Date.now();

      try {
        const response = await options.fetchImpl(endpoint, {
          method: 'GET',
          signal,
        });

        const latencyMs = Date.now() - startedAt;

        if (!response.ok) {
          return {
            ok: false,
            latencyMs,
            message: `SymPy CAS health check failed with HTTP ${response.status}`,
            timestamp: Date.now(),
          };
        }

        const payload = (await parseJson(response)) as
          | SympyResponse<never>
          | null;

        return {
          ok: payload?.ok ?? true,
          latencyMs,
          message: payload?.message ?? payload?.error?.message,
          timestamp: Date.now(),
        };
      } catch (error) {
        return {
          ok: false,
          latencyMs: undefined,
          message: error instanceof Error ? error.message : String(error),
          timestamp: Date.now(),
        };
      } finally {
        cleanup();
      }
    },
    async evaluate(expression, evaluationOptions) {
      const scope = evaluationOptions?.scope ?? null;
      const precision = evaluationOptions?.precision;

      const payload = await request<unknown>(
        baseUrl,
        'evaluate',
        {
          expression,
          scope,
          precision,
        },
        options,
        evaluationOptions,
      );

      return toEvaluateResult(payload);
    },
    async simplify(expression, evaluationOptions) {
      const scope = evaluationOptions?.scope ?? null;

      const result = await request<unknown>(
        baseUrl,
        'simplify',
        {
          expression,
          scope,
        },
        options,
        evaluationOptions,
      );

      if (typeof result === 'string') {
        return result;
      }

      if (result && typeof result === 'object' && 'formatted' in result) {
        return String((result as Record<string, unknown>).formatted);
      }

      return String(result);
    },
    async derivative(expression, variable = 'x', executionOptions) {
      const result = await request<unknown>(
        baseUrl,
        'derivative',
        {
          expression,
          variable,
        },
        options,
        executionOptions,
      );

      return String(result);
    },
    async integrate(expression, variable = 'x', executionOptions) {
      const result = await request<unknown>(
        baseUrl,
        'integrate',
        {
          expression,
          variable,
        },
        options,
        executionOptions,
      );

      return String(result);
    },
    async solve(equation, variable = 'x', executionOptions) {
      const result = await request<unknown>(
        baseUrl,
        'solve',
        {
          equation,
          variable,
        },
        options,
        executionOptions,
      );

      if (Array.isArray(result)) {
        return result.map((value) => String(value));
      }

      if (result && typeof result === 'object' && 'solutions' in result) {
        const record = result as Record<string, unknown>;
        if (Array.isArray(record.solutions)) {
          return record.solutions.map((value) => String(value));
        }
      }

      return [String(result)];
    },
    async matrixMultiply(left, right, executionOptions) {
      const result = await request<unknown>(
        baseUrl,
        'matrixMultiply',
        {
          left,
          right,
        },
        options,
        executionOptions,
      );

      if (Array.isArray(result)) {
        return result.map((row) => {
          if (!Array.isArray(row)) {
            throw new CasAdapterError(
              'matrixMultiply',
              'SymPy CAS returned a malformed matrix row',
              row,
            );
          }

          return row.map((entry) => {
            if (typeof entry === 'number') {
              return entry;
            }

            const parsed = Number.parseFloat(String(entry));
            if (!Number.isFinite(parsed)) {
              throw new CasAdapterError(
                'matrixMultiply',
                'SymPy CAS returned a non-numeric matrix entry',
                entry,
              );
            }

            return parsed;
          });
        });
      }

      throw new CasAdapterError(
        'matrixMultiply',
        'SymPy CAS returned an unexpected response for matrix multiplication',
        result,
      );
    },
    async determinant(matrix, executionOptions) {
      const result = await request<unknown>(
        baseUrl,
        'determinant',
        {
          matrix,
        },
        options,
        executionOptions,
      );

      if (typeof result === 'number') {
        return result;
      }

      const parsed = Number.parseFloat(String(result));

      if (!Number.isFinite(parsed)) {
        throw new CasAdapterError(
          'determinant',
          'SymPy CAS returned a non-numeric determinant',
          result,
        );
      }

      return parsed;
    },
    async randomSample(randomOptions) {
      const result = await request<unknown>(
        baseUrl,
        'randomSample',
        serialiseRandomSampleOptions(randomOptions),
        options,
        randomOptions,
      );

      return normaliseRandomSample(result);
    },
  };
}
