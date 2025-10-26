import { auth } from '@/app/(auth)/auth';
import { streamMathTraceAsSse } from '@/lib/ai/math/tracing';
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
    const stream = await streamMathTraceAsSse({
      traceId,
      userId: session.user.id,
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }
}
