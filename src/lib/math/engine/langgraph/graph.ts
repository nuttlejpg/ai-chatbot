import type {
  MathEngineMode,
  MathGraphState,
} from '../types';
import {
  type LangGraphExecutionEvent,
  type LangGraphNodeContext,
  type LangGraphNodeKey,
  type LangGraphState,
  type LangGraphNodeResult,
} from './types';
import { parseNode } from './nodes/parse';
import { planNode } from './nodes/plan';
import { decomposeNode } from './nodes/decompose';
import { casNode } from './nodes/cas';
import { verifyNode } from './nodes/verify';
import { reflectNode } from './nodes/reflect';
import { routeNode } from './nodes/route';
import { buildStepsFromNode, cloneState, mergeState } from './utils';

const NODE_SEQUENCE: Record<LangGraphNodeKey, LangGraphNodeKey | 'stop'> = {
  parse: 'plan',
  plan: 'decompose',
  decompose: 'tool',
  tool: 'verify',
  verify: 'reflect',
  reflect: 'route',
  route: 'stop',
};

import type { LangGraphNodeResult } from './types';

type NodeHandler = (
  state: LangGraphState,
  context: LangGraphNodeContext,
) => LangGraphNodeResult;

const NODE_HANDLERS: Record<LangGraphNodeKey, NodeHandler> = {
  parse: parseNode,
  plan: planNode,
  decompose: decomposeNode,
  tool: casNode,
  verify: verifyNode,
  reflect: reflectNode,
  route: routeNode,
};

export interface ExecuteLangGraphArgs {
  sessionId: string;
  input: string;
  mode: MathEngineMode;
  state?: MathGraphState;
  startNode?: LangGraphNodeKey;
  resumeFromStep?: number;
  maxSteps: number;
  random: () => number;
  metadata?: Record<string, unknown>;
}

function normaliseState(
  input: string,
  _mode: MathEngineMode,
  state?: MathGraphState,
): LangGraphState {
  const existing = (state as LangGraphState | undefined) ?? {};

  return {
    ...existing,
    originalInput: input,
    stepHistory: existing.stepHistory ?? [],
    nextNode: existing.nextNode,
  } satisfies LangGraphState;
}

export async function* executeLangGraph(
  args: ExecuteLangGraphArgs,
): AsyncGenerator<LangGraphExecutionEvent> {
  let state = normaliseState(args.input, args.mode, args.state);
  let currentNode: LangGraphNodeKey | 'stop' =
    (state.nextNode as LangGraphNodeKey | undefined) ?? args.startNode ?? 'parse';
  let stepIndex = args.resumeFromStep ?? 0;
  let finalSummary: string | undefined;
  let finalDiagnostics: Record<string, unknown> | undefined;

  while (currentNode !== 'stop') {
    const handler = NODE_HANDLERS[currentNode];

    if (!handler) {
      throw new Error(`Unknown LangGraph node: ${currentNode}`);
    }

    const context: LangGraphNodeContext = {
      sessionId: args.sessionId,
      input: args.input,
      mode: args.mode,
      random: args.random,
      maxSteps: args.maxSteps,
      resumeFromStep: args.resumeFromStep ?? 0,
      stepIndex,
      isAnalytical: args.mode === 'analytical',
      metadata: args.metadata,
    };

    const result = handler(state, context);

    if (result.steps && result.steps.length > 0) {
      const steps = buildStepsFromNode({
        sessionId: args.sessionId,
        startIndex: stepIndex,
        nodeContext: context,
        steps: result.steps,
      });

      stepIndex += steps.length;

      state = {
        ...state,
        stepHistory: [...(state.stepHistory ?? []), ...steps],
      } satisfies LangGraphState;

      const checkpointState: LangGraphState = {
        ...state,
        lastNode: currentNode,
      } satisfies LangGraphState;

      yield {
        type: 'step',
        steps,
        state: cloneState(checkpointState),
        stepIndex: stepIndex - 1,
        nextNode: result.next ?? NODE_SEQUENCE[currentNode],
      } satisfies LangGraphExecutionEvent;
    }

    state = mergeState(state, {
      ...result.stateUpdates,
      lastNode: currentNode,
      nextNode: result.next ?? NODE_SEQUENCE[currentNode],
    });

    finalSummary = result.summary ?? finalSummary;
    finalDiagnostics = result.diagnostics ?? finalDiagnostics;

    currentNode = result.next ?? NODE_SEQUENCE[currentNode];

    if (stepIndex >= args.maxSteps) {
      const interruptState: LangGraphState = {
        ...state,
        nextNode: currentNode,
      } satisfies LangGraphState;

      yield {
        type: 'interrupt',
        reason: 'max_steps',
        state: cloneState(interruptState),
        stepIndex: stepIndex - 1,
        nextNode: currentNode,
      } satisfies LangGraphExecutionEvent;
      return;
    }
  }

  const finalState: LangGraphState = {
    ...state,
    nextNode: 'stop',
  } satisfies LangGraphState;

  yield {
    type: 'complete',
    summary: finalSummary,
    state: cloneState(finalState),
    stepIndex: Math.max(stepIndex - 1, 0),
    nextNode: 'stop',
    reason: finalDiagnostics?.reason as string | undefined,
  } satisfies LangGraphExecutionEvent;
}
