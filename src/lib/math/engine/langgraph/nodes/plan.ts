import type { LangGraphNodeContext, LangGraphNodeResult } from '../types';
import {
  extractOperators,
  sanitizeExpression,
  splitAdditiveTerms,
} from '../../math-utils';

export function planNode(
  _state: Record<string, unknown>,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const canonical = sanitizeExpression(context.input);
  const operators = extractOperators(canonical);
  const subProblems = splitAdditiveTerms(canonical);
  const planSteps = [
    `Identify operators: ${operators.length ? operators.join(', ') : 'none'}`,
    'Simplify subexpressions if possible',
    'Apply computational tool to evaluate numeric result',
    'Verify solution numerically and reflect on reliability',
  ];

  const confidenceBase = context.isAnalytical ? 1 : 0.85;
  const confidence = context.isAnalytical
    ? 1
    : Math.min(confidenceBase + context.random() * 0.1, 0.95);

  return {
    stateUpdates: {
      plan: planSteps,
      subProblems,
    },
    steps: [
      {
        rule: 'plan',
        result: planSteps.join('\n'),
        justification: 'Outlined a multi-step plan to solve the problem.',
        confidence,
        tool: 'langgraph:planner',
        verificationStatus: 'verified',
        metadata: {
          operators,
          subProblems,
        },
      },
    ],
    next: 'decompose',
  } satisfies LangGraphNodeResult;
}
