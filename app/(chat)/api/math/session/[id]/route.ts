import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { getMathSessionForUser } from '@/lib/math/sessions';
import { serializeMathSession } from '@/lib/math/serializers';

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

  const mathSession = getMathSessionForUser({
    sessionId,
    userId: session.user.id,
  });

  if (!mathSession) {
    return new ChatSDKError('not_found:math').toResponse();
  }

  return Response.json(
    {
      session: serializeMathSession(mathSession),
    },
    { status: 200 },
  );
}
