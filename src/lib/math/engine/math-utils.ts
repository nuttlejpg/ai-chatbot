const SAFE_EXPRESSION = /^[0-9+\-*/().\s^]*$/;

function normaliseExponent(expression: string): string {
  return expression.replace(/\^/g, '**');
}

export function sanitizeExpression(expression: string): string {
  const trimmed = expression.trim();

  if (!SAFE_EXPRESSION.test(trimmed)) {
    const cleaned = trimmed.replace(/[^0-9+\-*/().\s^]/g, '');
    return cleaned;
  }

  return trimmed;
}

export function evaluateExpression(expression: string): number {
  const sanitized = sanitizeExpression(expression);
  const executable = normaliseExponent(sanitized);

  try {
    // biome-ignore lint/security/noGlobalEval: Input is sanitized to contain only math operators and digits.
    const value = Function(`"use strict"; return (${executable});`)();

    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new Error('Expression did not evaluate to a number.');
    }

    return value;
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : 'Failed to evaluate expression.',
    );
  }
}

export function extractOperators(expression: string): string[] {
  const operators = new Set<string>();

  for (const char of expression) {
    if ('+-*/^'.includes(char)) {
      operators.add(char);
    }
  }

  return Array.from(operators);
}

export function splitAdditiveTerms(expression: string): string[] {
  const sanitized = sanitizeExpression(expression);
  const terms: string[] = [];
  let depth = 0;
  let current = '';

  for (const char of sanitized) {
    if (char === '(') {
      depth += 1;
    }

    if (char === ')') {
      depth = Math.max(depth - 1, 0);
    }

    if (char === '+' && depth === 0) {
      if (current.trim()) {
        terms.push(current.trim());
      }
      current = '';
      continue;
    }

    current += char;
  }

  if (current.trim()) {
    terms.push(current.trim());
  }

  return terms.length > 0 ? terms : [sanitized];
}

export function formatLatex(expression: string): string {
  return sanitizeExpression(expression)
    .replace(/\*/g, ' \\cdot ')
    .replace(/\//g, ' \\div ')
    .replace(/\^/g, '^');
}

export function formatNumberLatex(value: number): string {
  if (!Number.isFinite(value)) {
    return '';
  }

  return value.toString();
}

export function computeDifference(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return Number.NaN;
  }

  return Math.abs(a - b);
}
