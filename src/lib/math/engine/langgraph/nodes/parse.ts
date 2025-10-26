import type {
  LangGraphNodeContext,
  LangGraphNodeResult,
  LangGraphState,
} from '../types';
import { formatLatex, sanitizeExpression } from '../../math-utils';

export function parseNode(
  _state: LangGraphState,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const canonical = sanitizeExpression(context.input);
  const latex = formatLatex(canonical);

  return {
    stateUpdates: {
      ast: canonical,
      latex,
      plan: [
        'Parse the expression into a syntax tree',
        'Determine solving strategy',
        'Compute numeric result',
        'Verify result and reflect',
      ],
    },
    steps: [
      {
        rule: 'parse',
        result: canonical,
        justification: 'Parsed the expression to build an abstract syntax representation.',
        confidence: context.isAnalytical ? 1 : 0.92,
        tool: 'langgraph:parser',
        verificationStatus: 'verified',
        latex: latex ?? null,
        input: context.input,
        metadata: {
          canonical,
        },
      },
    ],
    next: 'plan',
  } satisfies LangGraphNodeResult;
}
