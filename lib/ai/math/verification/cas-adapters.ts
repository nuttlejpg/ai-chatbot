import type { CasAdapter } from './types';

const FUNCTION_SCOPE: Record<string, (...args: Array<number>) => number> = {
  abs: Math.abs,
  acos: Math.acos,
  acosh: Math.acosh,
  asin: Math.asin,
  asinh: Math.asinh,
  atan: Math.atan,
  atanh: Math.atanh,
  atan2: Math.atan2,
  cbrt: Math.cbrt,
  ceil: Math.ceil,
  cos: Math.cos,
  cosh: Math.cosh,
  exp: Math.exp,
  floor: Math.floor,
  ln: Math.log,
  log: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  max: Math.max,
  min: Math.min,
  pow: Math.pow,
  random: Math.random,
  round: Math.round,
  sign: Math.sign,
  sin: Math.sin,
  sinh: Math.sinh,
  sqrt: Math.sqrt,
  tan: Math.tan,
  tanh: Math.tanh,
};

const CONSTANT_SCOPE: Record<string, number> = {
  e: Math.E,
  E: Math.E,
  pi: Math.PI,
  PI: Math.PI,
  tau: Math.PI * 2,
};

function normalizeExpression(expression: string) {
  return expression.replace(/\^/g, '**');
}

function evaluateWithScope(
  expression: string,
  variables: Record<string, number | boolean>,
) {
  const scope: Record<string, number | boolean | ((...args: number[]) => number)> = {
    ...FUNCTION_SCOPE,
    ...CONSTANT_SCOPE,
    ...variables,
  };

  const argNames = Object.keys(scope);
  const argValues = argNames.map((key) => scope[key]);
  const normalized = normalizeExpression(expression);

  // eslint-disable-next-line no-new-func
  const evaluator = new Function(
    ...argNames,
    '"use strict"; return (' + normalized + ');',
  );

  return evaluator(...argValues);
}

export class JavaScriptCasAdapter implements CasAdapter {
  public readonly name = 'js-evaluator';

  evaluate(
    expression: string,
    scope: Record<string, number | boolean>,
  ): number | boolean {
    return evaluateWithScope(expression, scope);
  }
}

export const defaultCasAdapters: ReadonlyArray<CasAdapter> = [
  new JavaScriptCasAdapter(),
];
