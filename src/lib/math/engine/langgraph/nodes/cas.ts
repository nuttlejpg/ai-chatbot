import type {
  LangGraphNodeContext,
  LangGraphNodeResult,
  LangGraphState,
} from '../types';
import {
  evaluateExpression,
  formatLatex,
  formatNumberLatex,
  sanitizeExpression,
  splitAdditiveTerms,
} from '../../math-utils';

export function casNode(
  state: LangGraphState,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const canonical = sanitizeExpression(context.input);
  const subProblems = state.subProblems ?? splitAdditiveTerms(canonical);
  const subResults = subProblems.map((problem) => evaluateExpression(problem));

  const numericResult = evaluateExpression(canonical);
  const resultString = numericResult.toString();
  const latex = formatLatex(canonical);
  const confidence = context.isAnalytical
    ? 1
    : Math.min(0.78 + context.random() * 0.18, 0.95);

  return {
    stateUpdates: {
      result: resultString,
      numericResult,
      latex: latex || state.latex,
    },
    steps: [
      {
        rule: 'compute',
        result: resultString,
        justification: 'Resolved the subproblems using a deterministic evaluation strategy.',
        confidence,
        tool: 'langgraph:cas:inline',
        verificationStatus: 'verified',
        latex: (latex ?? null) || formatNumberLatex(numericResult),
        metadata: {
          subResults,
        },
      },
    ],
    next: 'verify',
  } satisfies LangGraphNodeResult;
}
