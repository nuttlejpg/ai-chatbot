import { randomUUID } from 'node:crypto';
import {
  type MathEngine,
  type MathEngineContinueParams,
  type MathEngineEvent,
  type MathEngineStartParams,
  type MathGraphState,
  type MathCheckpointPayload,
  type MathStep,
} from '../types';
import {
  computeDifference,
  evaluateExpression,
  formatLatex,
  formatNumberLatex,
  sanitizeExpression,
} from '../math-utils';

function cloneState<T extends Record<string, unknown>>(state: T): T {
  return JSON.parse(JSON.stringify(state)) as T;
}

function createStepId(sessionId: string, index: number) {
  try {
    return randomUUID();
  } catch {
    return `${sessionId}-${index}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function shouldYield(stepIndex: number, resumeFromStep: number): boolean {
  return stepIndex >= resumeFromStep;
}

export class NativeMathEngine implements MathEngine {
  readonly name = 'native' as const;
  readonly supportsModes = ['analytical', 'exploratory'] as const;
  readonly deterministic = true;

  async *startSession(
    params: MathEngineStartParams,
  ): AsyncGenerator<MathEngineEvent> {
    const {
      sessionId,
      input,
      mode,
      maxSteps,
      resumeFromStep = 0,
      state: initialState,
    } = params;

    const state: MathGraphState = initialState ? { ...initialState } : {};
    const events: Array<MathEngineEvent> = [];

    let currentStepIndex = 0;
    let stepsEmitted = 0;

    const pushCheckpoint = (stepIndex: number): MathCheckpointPayload => {
      return {
        stepIndex,
        state: cloneState(state),
      };
    };

    const summary: Array<string> = [];

    try {
      if (!state.parsedExpression) {
        const canonical = sanitizeExpression(input);
        state.parsedExpression = canonical;
        state.latex = formatLatex(canonical);
        state.plan = [
          'Parse the expression',
          'Evaluate the parsed expression',
          'Verify the numerical result',
        ];

        if (shouldYield(currentStepIndex, resumeFromStep)) {
          const step: MathStep = {
            id: createStepId(sessionId, currentStepIndex),
            sessionId,
            index: currentStepIndex,
            input,
            rule: 'parse',
            result: state.parsedExpression,
            confidence: mode === 'analytical' ? 1 : 0.85,
            justification: 'Parsed the input expression into a canonical representation.',
            tool: 'native:parser',
            verificationStatus: 'verified',
            latex: state.latex ?? null,
            metadata: {
              canonical,
              plan: state.plan,
            },
          };

          const checkpoint = pushCheckpoint(currentStepIndex);
          events.push({
            type: 'step',
            step,
            checkpoint,
          });
          stepsEmitted += 1;
        }

        currentStepIndex += 1;
      }

      if (stepsEmitted >= maxSteps) {
        const checkpoint = pushCheckpoint(currentStepIndex - 1);
        events.push({
          type: 'interrupt',
          reason: 'max_steps',
          checkpoint,
        });

        for (const event of events) {
          yield event;
        }
        return;
      }

      if (state.result === undefined) {
        const canonical = (state.parsedExpression as string | undefined) ?? sanitizeExpression(input);
        const numericResult = evaluateExpression(canonical);
        state.result = numericResult;
        state.numericResult = numericResult;

        const resultLatex = formatNumberLatex(numericResult);

        if (shouldYield(currentStepIndex, resumeFromStep)) {
          const step: MathStep = {
            id: createStepId(sessionId, currentStepIndex),
            sessionId,
            index: currentStepIndex,
            input: canonical,
            rule: 'evaluate',
            result: String(numericResult),
            confidence: mode === 'analytical' ? 1 : 0.8,
            justification: 'Evaluated the expression deterministically using the inline solver.',
            tool: 'native:evaluator',
            verificationStatus: 'verified',
            latex: (resultLatex || state.latex) ?? null,
            metadata: {
              numeric: numericResult,
            },
          };

          const checkpoint = pushCheckpoint(currentStepIndex);
          events.push({ type: 'step', step, checkpoint });
          stepsEmitted += 1;
        }

        currentStepIndex += 1;
        summary.push(`Result: ${numericResult}`);
      }

      if (stepsEmitted >= maxSteps) {
        const checkpoint = pushCheckpoint(currentStepIndex - 1);
        events.push({ type: 'interrupt', reason: 'max_steps', checkpoint });
        for (const event of events) {
          yield event;
        }
        return;
      }

      if (!state.verification) {
        const canonical = (state.parsedExpression as string | undefined) ?? sanitizeExpression(input);
        const reevaluated = evaluateExpression(canonical);
        const originalNumeric = state.numericResult as number | undefined;
        const tolerance = 1e-9;
        const differenceValue =
          originalNumeric !== undefined
            ? computeDifference(originalNumeric, reevaluated)
            : null;
        const verified =
          originalNumeric === undefined
            ? true
            : differenceValue !== null && differenceValue <= tolerance;

        state.verification = {
          verified,
          difference: differenceValue,
          tolerance,
        };

        if (shouldYield(currentStepIndex, resumeFromStep)) {
          const step: MathStep = {
            id: createStepId(sessionId, currentStepIndex),
            sessionId,
            index: currentStepIndex,
            input: String(state.result ?? canonical),
            rule: 'verify',
            result: verified ? 'Verification passed' : 'Verification failed',
            confidence: verified ? 1 : 0.25,
            justification: verified
              ? 'Recomputed the expression and matched the result within tolerance.'
              : 'Recomputation diverged outside the accepted tolerance.',
            tool: 'native:verifier',
            verificationStatus: verified ? 'verified' : 'failed',
            latex: state.latex ?? formatLatex(canonical),
            metadata: {
              difference,
              tolerance,
            },
          };

          const checkpoint = pushCheckpoint(currentStepIndex);
          events.push({ type: 'step', step, checkpoint });
          stepsEmitted += 1;
        }

        currentStepIndex += 1;
      }

      const checkpoint = pushCheckpoint(currentStepIndex - 1);
      events.push({
        type: 'complete',
        summary: summary.join('\n'),
        checkpoint,
      });
    } catch (error) {
      const err =
        error instanceof Error ? error : new Error((error as any)?.message ?? 'Unknown error');
      const checkpoint = pushCheckpoint(Math.max(currentStepIndex - 1, 0));
      events.push({ type: 'error', error: err, checkpoint });
    }

    for (const event of events) {
      yield event;
    }
  }

  async *continueSession(
    params: MathEngineContinueParams,
  ): AsyncGenerator<MathEngineEvent> {
    const {
      checkpoint,
      state: initialState,
      resumeFromStep,
      ...rest
    } = params;

    const nextResumeFrom =
      resumeFromStep ?? (checkpoint ? checkpoint.stepIndex + 1 : 0);

    yield* this.startSession({
      ...rest,
      state: checkpoint?.state ?? initialState,
      resumeFromStep: nextResumeFrom,
    });
  }
}
