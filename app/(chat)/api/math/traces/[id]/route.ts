import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { getMathTrace } from '@/lib/math/sessions';
import { serializeMathTrace } from '@/lib/math/serializers';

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

  const traceId = params.id;

  if (!traceId) {
    return new ChatSDKError('bad_request:math').toResponse();
  }

  const trace = getMathTrace({
    traceId,
    userId: session.user.id,
  });

  if (!trace) {
    return new ChatSDKError('not_found:math').toResponse();
  }

  return Response.json(
    {
      trace: serializeMathTrace(trace),
    },
    { status: 200 },
  );
}
