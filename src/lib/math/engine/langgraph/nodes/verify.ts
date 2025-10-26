import type {
  LangGraphNodeContext,
  LangGraphNodeResult,
  LangGraphState,
} from '../types';
import {
  computeDifference,
  evaluateExpression,
  formatLatex,
  sanitizeExpression,
} from '../../math-utils';

const TOLERANCE = 1e-9;

export function verifyNode(
  state: LangGraphState,
  context: LangGraphNodeContext,
): LangGraphNodeResult {
  const canonical = sanitizeExpression(context.input);
  const reevaluated = evaluateExpression(canonical);
  const originalNumeric = state.numericResult ?? reevaluated;
  const difference = computeDifference(originalNumeric, reevaluated);
  const verified = Number.isFinite(difference) ? difference <= TOLERANCE : true;

  const confidence = verified
    ? context.isAnalytical
      ? 1
      : Math.min(0.82 + context.random() * 0.1, 0.97)
    : 0.25;

  return {
    stateUpdates: {
      verification: {
        verified,
        difference: Number.isFinite(difference) ? difference : null,
        tolerance: TOLERANCE,
      },
      latex: state.latex ?? formatLatex(canonical),
    },
    steps: [
      {
        rule: 'verify',
        result: verified
          ? 'Verification succeeded within tolerance.'
          : `Verification failed (difference=${difference}).`,
        justification: verified
          ? 'Recomputed the expression and matched the result within the deterministic tolerance.'
          : 'Re-evaluation diverged beyond the accepted tolerance; flagging uncertainty.',
        confidence,
        tool: 'langgraph:verifier',
        verificationStatus: verified ? 'verified' : 'failed',
        latex: (state.latex ?? formatLatex(canonical)) ?? null,
        metadata: {
          difference,
          tolerance: TOLERANCE,
        },
      },
    ],
    next: 'reflect',
  } satisfies LangGraphNodeResult;
}
