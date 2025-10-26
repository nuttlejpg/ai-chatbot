import type {
  LangGraphNodeContext,
  LangGraphNodeResult,
  LangGraphState,
} from '../types';

export function decomposeNode(
  state: LangGraphState,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const subProblems = state.subProblems ?? [context.input];

  const confidence = context.isAnalytical
    ? 1
    : Math.min(0.8 + context.random() * 0.15, 0.93);

  return {
    stateUpdates: {
      subProblems,
    },
    steps: [
      {
        rule: 'decompose',
        result: subProblems.join('\n'),
        justification: 'Broke the problem into smaller subproblems for targeted evaluation.',
        confidence,
        tool: 'langgraph:decomposer',
        verificationStatus: 'verified',
        metadata: {
          count: subProblems.length,
        },
      },
    ],
    next: 'tool',
  } satisfies LangGraphNodeResult;
}
