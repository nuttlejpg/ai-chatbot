export interface CasExecutionOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface CasEvaluationOptions extends CasExecutionOptions {
  scope?: Record<string, number | string>;
  precision?: number;
}

export type CasRandomPredicate = string | { expression: string };

export interface CasRandomSampleOptions extends CasExecutionOptions {
  variable?: string;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  count?: number;
  predicates?: CasRandomPredicate[];
  maxAttempts?: number;
}

export interface CasRandomSampleResult {
  values: number[];
  attempts: number;
  satisfied: number;
}

export interface CasEvaluateResult {
  raw: unknown;
  numeric: number | null;
  formatted: string | null;
}

export interface CasHealth {
  ok: boolean;
  latencyMs?: number;
  message?: string;
  timestamp: number;
}

export interface CasAdapter {
  readonly id: string;
  readonly name: string;
  readonly remote: boolean;
  healthCheck(options?: CasExecutionOptions): Promise<CasHealth>;
  evaluate(
    expression: string,
    options?: CasEvaluationOptions,
  ): Promise<CasEvaluateResult>;
  simplify(expression: string, options?: CasEvaluationOptions): Promise<string>;
  derivative(
    expression: string,
    variable?: string,
    options?: CasExecutionOptions,
  ): Promise<string>;
  integrate(
    expression: string,
    variable?: string,
    options?: CasExecutionOptions,
  ): Promise<string>;
  solve(
    equation: string,
    variable?: string,
    options?: CasExecutionOptions,
  ): Promise<string[]>;
  matrixMultiply(
    left: number[][],
    right: number[][],
    options?: CasExecutionOptions,
  ): Promise<number[][]>;
  determinant(matrix: number[][], options?: CasExecutionOptions): Promise<number>;
  randomSample(options?: CasRandomSampleOptions): Promise<CasRandomSampleResult>;
}

export interface CasAdapterResolution {
  adapter: CasAdapter;
  fallback?: CasAdapter;
  source: string;
  degraded: boolean;
  health?: CasHealth;
  failure?: Error;
}

export class CasAdapterError extends Error {
  readonly operation: string;
  readonly originalError?: unknown;

  constructor(operation: string, message: string, originalError?: unknown) {
    super(message);
    this.name = 'CasAdapterError';
    this.operation = operation;
    this.originalError = originalError;

    if (originalError !== undefined) {
      (this as { cause?: unknown }).cause = originalError;
    }
  }
}
