import {
  all,
  create,
  type BigNumber,
  type Complex,
  type Fraction,
  type MathArray,
  type MathJsInstance,
  type MathNode,
  type Matrix,
} from 'mathjs';

import {
  CasAdapterError,
  type CasAdapter,
  type CasEvaluateResult,
  type CasRandomSampleOptions,
  type CasRandomSampleResult,
} from './types';
import { normaliseOptionalNumber, predicateToExpression } from './utils';

const math: MathJsInstance = create(all, {
  number: 'number',
  precision: 64,
});

function toNumeric(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (value === null || value === undefined) {
    return null;
  }

  const type = math.typeOf(value as never);

  switch (type) {
    case 'BigNumber':
      return (value as BigNumber).toNumber();
    case 'Fraction':
      return (value as Fraction).valueOf();
    case 'Complex': {
      const complex = value as Complex;
      return complex.im === 0 ? complex.re : null;
    }
    case 'Matrix': {
      const matrix = value as Matrix;
      const array = matrix.toArray() as MathArray;
      if (Array.isArray(array) && array.length === 1) {
        return toNumeric((array as MathArray)[0]);
      }
      return null;
    }
    default: {
      if (Array.isArray(value) && value.length === 1) {
        return toNumeric(value[0]);
      }
      if (typeof value === 'object' && value !== null) {
        if ('value' in (value as Record<string, unknown>)) {
          return toNumeric((value as Record<string, unknown>).value);
        }
        if ('toNumber' in (value as Record<string, unknown>)) {
          try {
            const candidate = (value as { toNumber: () => number }).toNumber();
            return Number.isFinite(candidate) ? candidate : null;
          } catch (error) {
            return null;
          }
        }
      }
      return null;
    }
  }
}

function toFormatted(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  try {
    return math.format(value as never, { precision: 14 });
  } catch (error) {
    try {
      return String(value);
    } catch (stringError) {
      return null;
    }
  }
}

function buildResult(raw: unknown): CasEvaluateResult {
  return {
    raw,
    numeric: toNumeric(raw),
    formatted: toFormatted(raw),
  };
}

function createScope(scope?: Record<string, number | string>) {
  if (!scope) return undefined;

  const entries = Object.entries(scope).map(([key, value]) => {
    if (typeof value === 'number') {
      return [key, value];
    }

    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value);
      if (Number.isFinite(parsed)) {
        return [key, parsed];
      }
    }

    return [key, value];
  });

  return Object.fromEntries(entries);
}

async function runOperation<T>(
  operation: string,
  executor: () => T | Promise<T>,
): Promise<T> {
  try {
    return await executor();
  } catch (error) {
    if (error instanceof CasAdapterError) {
      throw error;
    }

    throw new CasAdapterError(
      operation,
      `Math.js operation "${operation}" failed`,
      error,
    );
  }
}

function ensureMatrix(matrix: number[][], name: string) {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    throw new CasAdapterError(name, `${name} requires a non-empty matrix`);
  }

  for (const row of matrix) {
    if (!Array.isArray(row) || row.length === 0) {
      throw new CasAdapterError(
        name,
        `${name} requires matrices with at least one column`,
      );
    }
  }
}

function matrixToNumbers(matrix: Matrix): number[][] {
  const array = matrix.toArray() as MathArray;

  return (array as MathArray).map((row) => {
    const entries = Array.isArray(row) ? row : [row];

    return entries.map((entry) => {
      const numeric = toNumeric(entry ?? null);
      if (numeric === null) {
        throw new CasAdapterError(
          'matrix',
          'Unable to convert matrix entry to a numeric value',
        );
      }
      return numeric;
    });
  }) as number[][];
}

function normalisePredicates(predicates?: CasRandomSampleOptions['predicates']) {
  if (!predicates || predicates.length === 0) {
    return [] as string[];
  }

  return predicates
    .map((predicate) => predicateToExpression(predicate))
    .filter((predicate) => predicate.length > 0);
}

function clampAttempts(count: number, requested?: number): number {
  const minimum = count * 10;
  if (!requested || requested <= 0) {
    return minimum;
  }
  return Math.max(minimum, Math.floor(requested));
}

export function createMathjsCasAdapter(): CasAdapter {
  return {
    id: 'mathjs',
    name: 'Math.js',
    remote: false,
    async healthCheck() {
      return {
        ok: true,
        latencyMs: 0,
        timestamp: Date.now(),
      };
    },
    evaluate(expression, options) {
      return runOperation('evaluate', () => {
        const raw = math.evaluate(expression, createScope(options?.scope));
        return buildResult(raw);
      });
    },
    simplify(expression, options) {
      return runOperation('simplify', () => {
        const node = math.simplify(expression, createScope(options?.scope));
        return node.toString();
      });
    },
    derivative(expression, variable = 'x') {
      return runOperation('derivative', () => {
        const node = math.derivative(expression, variable);
        return node.toString();
      });
    },
    integrate(expression, variable = 'x') {
      return runOperation('integrate', () => {
        const integralFn = (
          math as MathJsInstance & {
            integral?: (expression: string, variable: string) => MathNode;
          }
        ).integral;

        if (!integralFn) {
          throw new CasAdapterError(
            'integrate',
            'Math.js integral capability is not available',
          );
        }

        const node = integralFn(expression, variable);
        return node.toString();
      });
    },
    solve(equation, variable = 'x') {
      return runOperation('solve', () => {
        const solutions = math.solve(equation, variable as never);

        const toString = (value: unknown) => toFormatted(value) ?? String(value);

        if (Array.isArray(solutions)) {
          return solutions.map((solution) => toString(solution));
        }

        const type = math.typeOf(solutions as never);

        if (type === 'Matrix') {
          const matrix = solutions as Matrix;
          const array = matrix.toArray() as MathArray;
          return (array as MathArray).flat().map((value) => toString(value));
        }

        return [toString(solutions)];
      });
    },
    matrixMultiply(left, right) {
      return runOperation('matrixMultiply', () => {
        ensureMatrix(left, 'matrixMultiply');
        ensureMatrix(right, 'matrixMultiply');

        const product = math.multiply(
          math.matrix(left),
          math.matrix(right),
        ) as Matrix;

        return matrixToNumbers(product);
      });
    },
    determinant(matrix) {
      return runOperation('determinant', () => {
        ensureMatrix(matrix, 'determinant');
        const determinant = math.det(math.matrix(matrix));
        const numeric = toNumeric(determinant);

        if (numeric === null) {
          throw new CasAdapterError(
            'determinant',
            'Unable to compute determinant as a finite numeric value',
          );
        }

        return numeric;
      });
    },
    randomSample(options) {
      return runOperation('randomSample', () => {
        const variable = options?.variable ?? 'x';
        const integer = options?.integer ?? false;
        const count = Math.max(1, Math.floor(options?.count ?? 1));
        const min = normaliseOptionalNumber(options?.min) ?? 0;
        const max = normaliseOptionalNumber(options?.max) ?? 1;
        const step = normaliseOptionalNumber(options?.step);
        const predicates = normalisePredicates(options?.predicates);
        const attemptsLimit = clampAttempts(count, options?.maxAttempts);

        if (integer) {
          const lower = Math.ceil(Math.min(min, max));
          const upper = Math.floor(Math.max(min, max));

          if (lower > upper) {
            throw new CasAdapterError(
              'randomSample',
              'No integers within the provided bounds',
            );
          }
        } else if (min === max) {
          return {
            values: Array.from({ length: count }, () => min),
            attempts: 1,
            satisfied: count,
          } satisfies CasRandomSampleResult;
        }

        const results: number[] = [];
        let attempts = 0;
        const scope: Record<string, number> = {};

        while (results.length < count && attempts < attemptsLimit) {
          attempts += 1;

          let candidate: number;

          if (integer) {
            const lower = Math.ceil(Math.min(min, max));
            const upperExclusive = Math.floor(Math.max(min, max)) + 1;
            candidate = math.randomInt(lower, upperExclusive);
          } else {
            const lower = Math.min(min, max);
            const upper = Math.max(min, max);
            candidate = math.random(lower, upper);

            if (step && step > 0) {
              const offset = candidate - lower;
              const steps = Math.round(offset / step);
              candidate = Number.parseFloat((lower + steps * step).toFixed(12));
            }
          }

          scope[variable] = candidate;

          const satisfies = predicates.every((predicate) => {
            try {
              const evaluation = math.evaluate(predicate, scope);

              if (typeof evaluation === 'boolean') {
                return evaluation;
              }

              if (typeof evaluation === 'number') {
                return evaluation !== 0;
              }

              return Boolean(evaluation);
            } catch (error) {
              return false;
            }
          });

          if (!satisfies) {
            continue;
          }

          results.push(candidate);
        }

        return {
          values: results,
          attempts,
          satisfied: results.length,
        } satisfies CasRandomSampleResult;
      });
    },
  };
}
