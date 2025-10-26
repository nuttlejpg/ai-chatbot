import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { isMathSessionsEnabled } from '@/lib/math/environment';
import { trackMathRateLimit } from '@/lib/math/rate-limit';
import {
  resolveMathAgentConfig,
  toPublicMathConfig,
} from '@/lib/math/service';
import { createMathSession } from '@/lib/math/sessions';
import {
  serializeMathSession,
  serializeMathStep,
} from '@/lib/math/serializers';
import type { MathConfigInput } from '@/lib/math/types';
import { ZodError } from 'zod';
import { mathSessionCreateSchema, type MathSessionCreateInput } from '../schema';

const RATE_LIMIT_WINDOW_MS = 60_000;

function normalizeOverrides(
  overrides: MathConfigInput | undefined,
  mode: MathConfigInput['mode'],
) {
  if (!overrides && !mode) {
    return undefined;
  }

  const next: MathConfigInput = { ...(overrides ?? {}) };

  if (mode) {
    if (next.mode && next.mode !== mode) {
      throw new ChatSDKError(
        'bad_request:math',
        'Conflicting math modes were provided. Please choose one mode.',
      );
    }

    next.mode = mode;
  }

  return next;
}

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  if (!isMathSessionsEnabled()) {
    return new ChatSDKError('forbidden:math').toResponse();
  }

  let payload: MathSessionCreateInput;

  try {
    const json = await request.json();
    payload = mathSessionCreateSchema.parse(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:math', message).toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }

  let normalizedOverrides: MathConfigInput | undefined;

  try {
    normalizedOverrides = normalizeOverrides(
      payload.overrides,
      payload.mode,
    );
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    throw error;
  }

  const rateLimit = trackMathRateLimit(session.user.id);

  if (!rateLimit.allowed) {
    return new ChatSDKError('rate_limit:math').toResponse();
  }

  const resolved = resolveMathAgentConfig(session.user.id, normalizedOverrides);
  const publicConfig = toPublicMathConfig(resolved);


  const { session: createdSession, step, trace } = createMathSession({
    userId: session.user.id,
    input: payload.problem,
    config: publicConfig,
  });

  return Response.json(
    {
      ok: true,
      session: serializeMathSession(createdSession),
      step: serializeMathStep(step),
      traceId: trace.id,
      rateLimit: {
        remaining: rateLimit.remaining,
        windowMs: RATE_LIMIT_WINDOW_MS,
      },
    },
    { status: 200 },
  );
}
