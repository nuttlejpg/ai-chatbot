import { auth } from '@/app/(auth)/auth';
import { streamMathTraceAsJsonl } from '@/lib/ai/math/tracing';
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
    const stream = await streamMathTraceAsJsonl({
      traceId,
      userId: session.user.id,
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Content-Disposition': `attachment; filename="math-trace-${traceId}.jsonl"`,
      },
    });
  } catch (error) {
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }
}
