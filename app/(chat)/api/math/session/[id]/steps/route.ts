import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { listMathStepsForUser } from '@/lib/math/sessions';
import { serializeMathStep } from '@/lib/math/serializers';

interface Params {
  params: {
    id: string;
  };
}

export async function GET(_: Request, { params }: Params) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  const sessionId = params.id;

  if (!sessionId) {
    return new ChatSDKError('bad_request:math').toResponse();
  }

  const steps = listMathStepsForUser({
    sessionId,
    userId: session.user.id,
  });

  if (!steps) {
    return new ChatSDKError('not_found:math').toResponse();
  }

  return Response.json(
    {
      steps: steps.map((step) => serializeMathStep(step)),
    },
    { status: 200 },
  );
}
