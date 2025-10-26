import {
  type MathEngine,
  type MathEngineContinueParams,
  type MathEngineEvent,
  type MathEngineStartParams,
  type MathGraphState,
  type MathCheckpointPayload,
} from '../types';
import { executeLangGraph } from './graph';
import { createSeededRandom } from './utils';
import { resolveMathSeed } from '../../config';

export interface LangGraphCheckpointer {
  save: (sessionId: string, checkpoint: MathCheckpointPayload) => Promise<void>;
}

function getCheckpointer(metadata?: Record<string, unknown>): LangGraphCheckpointer | null {
  const candidate = metadata?.checkpointer;

  if (
    candidate &&
    typeof candidate === 'object' &&
    'save' in candidate &&
    typeof (candidate as any).save === 'function'
  ) {
    return candidate as LangGraphCheckpointer;
  }

  return null;
}

export class LangGraphMathEngine implements MathEngine {
  readonly name = 'langgraph' as const;
  readonly supportsModes = ['analytical', 'exploratory'] as const;
  readonly deterministic = false;

  async *startSession(
    params: MathEngineStartParams,
    callbacks?: { onCheckpoint?: (checkpoint: MathCheckpointPayload) => Promise<void> | void },
  ): AsyncGenerator<MathEngineEvent> {
    const {
      sessionId,
      input,
      mode,
      seed,
      resumeFromStep = 0,
      metadata,
      maxSteps,
      state: initialState,
    } = params;

    const resolvedSeed = resolveMathSeed(mode, seed);
    const random = createSeededRandom(resolvedSeed);
    const checkpointer = getCheckpointer(metadata);

    for await (const event of executeLangGraph({
      sessionId,
      input,
      mode,
      state: initialState as MathGraphState | undefined,
      resumeFromStep,
      maxSteps,
      random,
      metadata,
    })) {
      const checkpoint: MathCheckpointPayload = {
        stepIndex: event.stepIndex,
        state: event.state,
        extras: {
          nextNode: event.nextNode,
          reason: event.reason,
        },
      };

      if (checkpointer) {
        await checkpointer.save(sessionId, checkpoint);
      }

      if (callbacks?.onCheckpoint) {
        await callbacks.onCheckpoint(checkpoint);
      }

      switch (event.type) {
        case 'step': {
          for (const step of event.steps ?? []) {
            yield {
              type: 'step',
              step,
              checkpoint,
            } satisfies MathEngineEvent;
          }
          break;
        }
        case 'complete': {
          yield {
            type: 'complete',
            summary: event.summary,
            checkpoint,
          } satisfies MathEngineEvent;
          break;
        }
        case 'interrupt': {
          yield {
            type: 'interrupt',
            reason: event.reason ?? 'unknown',
            checkpoint,
          } satisfies MathEngineEvent;
          break;
        }
        default: {
          break;
        }
      }
    }
  }

  async *continueSession(
    params: MathEngineContinueParams,
    callbacks?: { onCheckpoint?: (checkpoint: MathCheckpointPayload) => Promise<void> | void },
  ): AsyncGenerator<MathEngineEvent> {
    const { checkpoint, resumeFromStep, state: initialState, ...rest } = params;

    const nextResumeFrom =
      resumeFromStep ?? (checkpoint ? checkpoint.stepIndex + 1 : 0);

    yield* this.startSession(
      {
        ...rest,
        state: (checkpoint?.state as MathGraphState | undefined) ?? initialState,
        resumeFromStep: nextResumeFrom,
      },
      callbacks,
    );
  }
}
