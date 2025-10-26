import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import {
  createMathSessionRecord,
  getMathSessionCountByUserId,
  saveMathStep,
  updateMathSessionStatus,
  upsertMathGraphCheckpoint,
} from '@/lib/db/queries';
import { generateUUID } from '@/lib/utils';
import {
  getMathMaxSteps,
  resolveMathSeed,
} from '@/src/lib/math/config';
import {
  resolveMathEngine,
  type MathEngine,
  type MathEngineEvent,
} from '@/src/lib/math/engine';
import type { MathCheckpointPayload } from '@/src/lib/math/engine/types';
import { DrizzleLangGraphCheckpointer } from '@/src/lib/math/db/checkpointer';
import {
  startMathSessionSchema,
  type StartMathSessionRequest,
} from '../schema';

const RATE_LIMIT_PER_MINUTE = 40;

function createSseResponse(stream: ReadableStream<Uint8Array>) {
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

async function persistCheckpoint(
  sessionId: string,
  checkpoint: MathCheckpointPayload,
) {
  await upsertMathGraphCheckpoint({
    sessionId,
    checkpoint,
  });
}

async function handleEngineEvent({
  event,
  engine,
  sessionId,
}: {
  event: MathEngineEvent;
  engine: MathEngine;
  sessionId: string;
}) {
  switch (event.type) {
    case 'step': {
      const step = event.step;
      await saveMathStep({
        sessionId,
        index: step.index,
        input: step.input,
        rule: step.rule,
        result: step.result,
        confidence: step.confidence,
        justification: step.justification,
        tool: step.tool,
        verificationStatus: step.verificationStatus,
        latex: step.latex ?? null,
        metadata: step.metadata ?? null,
      });
      break;
    }
    case 'complete': {
      await updateMathSessionStatus({ id: sessionId, status: 'completed' });
      break;
    }
    case 'interrupt': {
      await updateMathSessionStatus({ id: sessionId, status: 'interrupted' });
      break;
    }
    case 'error': {
      await updateMathSessionStatus({ id: sessionId, status: 'failed' });
      throw event.error;
    }
    default: {
      console.warn(`Unhandled math engine event for ${engine.name}`);
    }
  }
}

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  let body: StartMathSessionRequest;

  try {
    const json = await request.json();
    body = startMathSessionSchema.parse(json);
  } catch (error) {
    return new ChatSDKError('bad_request:api', error).toResponse();
  }

  try {
    const sessionsInWindow = await getMathSessionCountByUserId({
      userId: session.user.id,
      windowMinutes: 1,
    });

    if (sessionsInWindow >= RATE_LIMIT_PER_MINUTE) {
      return new ChatSDKError('rate_limit:math').toResponse();
    }

    const maxSteps = Math.min(
      body.maxSteps ?? getMathMaxSteps(),
      getMathMaxSteps(),
    );

    const engine = resolveMathEngine({ engine: body.engine, mode: body.mode });
    const deterministic = engine.deterministic || body.mode === 'analytical';
    const mathSessionId = generateUUID();

    await createMathSessionRecord({
      id: mathSessionId,
      userId: session.user.id,
      engine: engine.name,
      mode: body.mode,
      problem: body.problem,
      deterministic,
      seed: body.seed ?? resolveMathSeed(body.mode, body.seed),
      maxSteps,
    });

    const checkpointer = new DrizzleLangGraphCheckpointer(mathSessionId);

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder();

        const send = (payload: Record<string, unknown>) => {
          const chunk = encoder.encode(JSON.stringify(payload));
          controller.enqueue(chunk);
        };

        const metadata = {
          userId: session.user.id,
          checkpointer,
        } satisfies Record<string, unknown>;

        try {
          send({
            type: 'session',
            sessionId: mathSessionId,
            engine: engine.name,
            mode: body.mode,
            deterministic,
            maxSteps,
          });

          for await (const event of engine.startSession(
            {
              sessionId: mathSessionId,
              userId: session.user.id,
              input: body.problem,
              mode: body.mode,
              maxSteps,
              seed: body.seed,
              metadata,
            },
            {
              onCheckpoint: async (checkpoint) => {
                await persistCheckpoint(mathSessionId, checkpoint);
              },
            },
          )) {
            await handleEngineEvent({
              event,
              engine,
              sessionId: mathSessionId,
            });

            send({ ...event, sessionId: mathSessionId });
          }
        } catch (error) {
          console.error('Math engine error', error);
          send({
            type: 'error',
            message: error instanceof Error ? error.message : 'Unknown error',
          });
        } finally {
          controller.close();
        }
      },
    });

    return createSseResponse(stream);
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    console.error(error);
    return new ChatSDKError('internal_error:math').toResponse();
  }
}
