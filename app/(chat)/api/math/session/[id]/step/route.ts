import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { trackMathRateLimit } from '@/lib/math/rate-limit';
import {
  appendMathStep,
  getMathSessionForUser,
  type MathStepRole,
} from '@/lib/math/sessions';
import { serializeMathStep } from '@/lib/math/serializers';
import { ZodError } from 'zod';
import { mathSessionStepSchema, type MathSessionStepInput } from '../../../schema';

interface Params {
  params: {
    id: string;
  };
}

export async function POST(request: Request, { params }: Params) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  const sessionId = params.id;

  if (!sessionId) {
    return new ChatSDKError('bad_request:math').toResponse();
  }

  const mathSession = getMathSessionForUser({
    sessionId,
    userId: session.user.id,
  });

  if (!mathSession) {
    return new ChatSDKError('not_found:math').toResponse();
  }

  let payload: MathSessionStepInput;

  try {
    const json = await request.json();
    payload = mathSessionStepSchema.parse(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:math', message).toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }

  const rateLimit = trackMathRateLimit(session.user.id);

  if (!rateLimit.allowed) {
    return new ChatSDKError('rate_limit:math').toResponse();
  }

  const role: MathStepRole = payload.role ?? 'reasoning';

  const result = appendMathStep({
    sessionId,
    userId: session.user.id,
    input: payload.input,
    role,
  });

  if (!result) {
    const cause =
      role === 'verification'
        ? 'Verification requires an existing reasoning step to compare against.'
        : undefined;
    return new ChatSDKError('bad_request:math', cause).toResponse();
  }

  return Response.json(
    {
      step: serializeMathStep(result.step),
      traceId: result.trace.id,
      rateLimit: {
        remaining: rateLimit.remaining,
        windowMs: 60_000,
      },
    },
    { status: 200 },
  );
}
