import type {
  LangGraphNodeContext,
  LangGraphNodeResult,
  LangGraphState,
} from '../types';

export function reflectNode(
  state: LangGraphState,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const verified = state.verification?.verified ?? false;
  const difference = state.verification?.difference ?? null;

  const uncertaintyBase = context.isAnalytical ? 0 : 1 - Math.min(context.random(), 0.6);
  const uncertainty = verified ? uncertaintyBase * 0.1 : Math.max(uncertaintyBase, 0.4);

  const tags: string[] = [];

  if (!verified) {
    tags.push('needs_review');
  }

  if (!context.isAnalytical && uncertainty > 0.3) {
    tags.push('exploratory');
  }

  const reflectionSummary = verified
    ? 'Solution verified. Confidence is high.'
    : 'Verification indicates potential issues; recommend manual review.';

  const confidence = verified
    ? context.isAnalytical
      ? 1
      : Math.min(0.86 + context.random() * 0.1, 0.96)
    : Math.min(0.55 + context.random() * 0.1, 0.7);

  return {
    stateUpdates: {
      reflection: {
        summary: reflectionSummary,
        uncertainty,
        diagnostics: verified
          ? 'Deterministic check passed.'
          : `Difference observed during verification: ${difference}`,
      },
      uncertaintyTags: tags,
    },
    steps: [
      {
        rule: 'reflect',
        result: reflectionSummary,
        justification: verified
          ? 'Verified outcome supports analytical certainty.'
          : 'Flagged difference during verification; marking result as uncertain.',
        confidence,
        tool: 'langgraph:reflector',
        verificationStatus: verified ? 'verified' : 'uncertain',
        metadata: {
          uncertainty,
          tags,
        },
      },
    ],
    next: 'route',
  } satisfies LangGraphNodeResult;
}
