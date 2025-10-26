import { auth } from '@/app/(auth)/auth';
import { getMathTraceSnapshot } from '@/lib/ai/math/tracing';
import { ChatSDKError } from '@/lib/errors';

export async function GET(
  _: Request,
  { params }: { params: Promise<{ traceId: string }> },
) {
  const { traceId } = await params;

  if (!traceId) {
    return new ChatSDKError('bad_request:math').toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  try {
    const snapshot = await getMathTraceSnapshot({
      traceId,
      userId: session.user.id,
    });

    return Response.json(snapshot, { status: 200 });
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }
}
