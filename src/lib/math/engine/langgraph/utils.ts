import { randomUUID } from 'node:crypto';
import type { MathStep } from '../types';
import type {
  LangGraphNodeContext,
  LangGraphNodeStep,
  LangGraphState,
} from './types';

export function createSeededRandom(seed: number): () => number {
  let value = seed % 2147483647;

  if (value <= 0) {
    value += 2147483646;
  }

  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

export function cloneState<T>(state: T): T {
  return JSON.parse(JSON.stringify(state)) as T;
}

function createId(): string {
  try {
    return randomUUID();
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}

export function buildStepsFromNode({
  sessionId,
  startIndex,
  nodeContext,
  steps,
}: {
  sessionId: string;
  startIndex: number;
  nodeContext: LangGraphNodeContext;
  steps: Array<LangGraphNodeStep>;
}): Array<MathStep> {
  return steps.map((step, offset) => {
    return {
      id: createId(),
      sessionId,
      index: startIndex + offset,
      input: step.input ?? nodeContext.input,
      rule: step.rule,
      result: step.result,
      confidence: Math.min(Math.max(step.confidence, 0), 1),
      justification: step.justification,
      tool: step.tool ?? null,
      verificationStatus: step.verificationStatus,
      latex: step.latex ?? null,
      metadata: step.metadata ?? null,
    } satisfies MathStep;
  });
}

export function mergeState(
  current: LangGraphState,
  updates: Partial<LangGraphState> | undefined,
): LangGraphState {
  if (!updates) {
    return current;
  }

  return {
    ...current,
    ...updates,
    plan: updates.plan ?? current.plan,
    subProblems: updates.subProblems ?? current.subProblems,
    uncertaintyTags: updates.uncertaintyTags ?? current.uncertaintyTags,
    stepHistory: updates.stepHistory ?? current.stepHistory,
  };
}
