import type { CasExecutionOptions, CasRandomPredicate } from './types';

interface AbortContext {
  signal?: AbortSignal;
  cleanup: () => void;
}

export function createAbortContext(
  options?: CasExecutionOptions,
): AbortContext {
  const timeoutMs = options?.timeoutMs;
  const parentSignal = options?.signal;

  if (!timeoutMs) {
    return {
      signal: parentSignal,
      cleanup: () => {},
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  const abortListener = () => {
    controller.abort();
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', abortListener, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', abortListener);
      }
    },
  };
}

export function predicateToExpression(predicate: CasRandomPredicate): string {
  if (typeof predicate === 'string') {
    return predicate.trim();
  }

  const value = predicate.expression?.trim();
  return value ?? '';
}

export function normaliseOptionalNumber(
  value: number | null | undefined,
): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (Number.isNaN(value) || !Number.isFinite(value)) {
    return undefined;
  }

  return value;
}
