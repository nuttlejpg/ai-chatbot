import type {
  LangGraphNodeContext,
  LangGraphNodeResult,
  LangGraphState,
} from '../types';

export function routeNode(
  state: LangGraphState,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const verified = state.verification?.verified ?? false;
  const summary = verified
    ? 'LangGraph reasoning completed successfully.'
    : 'LangGraph reasoning completed with uncertainty.';

  const reason = verified ? undefined : 'uncertain';

  return {
    next: 'stop',
    summary,
    diagnostics: {
      reason,
      uncertainty: state.reflection?.uncertainty ?? null,
      tags: state.uncertaintyTags ?? [],
      mode: context.mode,
    },
  } satisfies LangGraphNodeResult;
}
