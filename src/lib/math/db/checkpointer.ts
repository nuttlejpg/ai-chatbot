import {
  getMathGraphCheckpointBySessionId,
  upsertMathGraphCheckpoint,
} from '@/lib/db/queries';
import type { MathCheckpointPayload } from '../engine/types';
import type { LangGraphCheckpointer } from '../engine/langgraph/engine';

export class DrizzleLangGraphCheckpointer implements LangGraphCheckpointer {
  constructor(private readonly sessionId: string) {}

  async save(_sessionId: string, checkpoint: MathCheckpointPayload): Promise<void> {
    await upsertMathGraphCheckpoint({
      sessionId: this.sessionId,
      checkpoint,
    });
  }

  static async load(sessionId: string): Promise<MathCheckpointPayload | null> {
    const record = await getMathGraphCheckpointBySessionId({ sessionId });

    if (!record) {
      return null;
    }

    return {
      stepIndex: record.stepIndex,
      state: (record.state ?? {}) as MathCheckpointPayload['state'],
      extras: (record.extras ?? undefined) as MathCheckpointPayload['extras'],
    } satisfies MathCheckpointPayload;
  }
}
