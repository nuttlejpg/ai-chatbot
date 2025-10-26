import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { trackMathRateLimit } from '@/lib/math/rate-limit';
import { getMathSessionForUser, rerunVerification } from '@/lib/math/sessions';
import { serializeMathStep } from '@/lib/math/serializers';

interface Params {
  params: {
    id: string;
  };
}

export async function POST(_: Request, { params }: Params) {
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

  const rateLimit = trackMathRateLimit(session.user.id);

  if (!rateLimit.allowed) {
    return new ChatSDKError('rate_limit:math').toResponse();
  }

  const result = rerunVerification({
    sessionId,
    userId: session.user.id,
  });

  if (!result) {
    return new ChatSDKError(
      'bad_request:math',
      'Verification requires an existing reasoning step to compare against.',
    ).toResponse();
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
