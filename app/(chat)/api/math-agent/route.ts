import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { executeMathAgent } from '@/lib/math/agent';
import { ZodError } from 'zod';
import { mathAgentRequestSchema, type MathAgentRequest } from './schema';

const RATE_LIMIT_WINDOW_MS = 60_000;

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  let payload: MathAgentRequest;

  try {
    const json = await request.json();
    payload = mathAgentRequestSchema.parse(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:math', message).toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }

  try {
    const result = await executeMathAgent({
      userId: session.user.id,
      prompt: payload.prompt,
      overrides: payload.overrides,
    });

    console.info({
      surface: 'math',
      event: 'math_agent.executed',
      metadata: result.telemetry,
    });

    return Response.json(
      {
        ok: true,
        result: {
          prompt: payload.prompt,
          answer: result.answer,
        },
        config: result.config,
        rateLimit: {
          remaining: result.rateLimit.remaining,
          windowMs: RATE_LIMIT_WINDOW_MS,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    console.error({
      surface: 'math',
      event: 'math_agent.error',
      message: 'Failed to execute math agent request',
      cause: error instanceof Error ? error.message : undefined,
    });

    return new ChatSDKError('bad_request:math').toResponse();
  }
}
