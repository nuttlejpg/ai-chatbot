import { auth } from '@/app/(auth)/auth';
import { createMathTraceLogger } from '@/lib/ai/math/tracing';
import { ChatSDKError } from '@/lib/errors';
import { trackMathRateLimit } from '@/lib/math/rate-limit';
import { resolveMathAgentConfig } from '@/lib/math/service';
import { ZodError } from 'zod';
import { mathAgentRequestSchema, type MathAgentRequest } from './schema';

function toPublicConfig(resolved: ReturnType<typeof resolveMathAgentConfig>) {
  return {
    baseUrl: resolved.baseUrl,
    model: resolved.model,
    mode: resolved.mode,
    temperature: resolved.temperature,
    hasKey: Boolean(resolved.apiKey),
    keySource: resolved.keySource,
    sources: resolved.sources,
  };
}

function evaluatePrompt(prompt: string) {
  if (!/^[0-9+\-*/().\s]+$/.test(prompt)) {
    return null;
  }

  try {
    // eslint-disable-next-line no-new-func
    const evaluate = Function(`return (${prompt})`);
    const result = evaluate();
    return typeof result === 'number' && Number.isFinite(result) ? result : null;
  } catch (error) {
    return null;
  }
}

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

  const rateLimit = trackMathRateLimit(session.user.id);

  if (!rateLimit.allowed) {
    return new ChatSDKError('rate_limit:math').toResponse();
  }

  const resolved = resolveMathAgentConfig(session.user.id, payload.overrides);
  const publicConfig = toPublicConfig(resolved);

  let traceLogger: Awaited<ReturnType<typeof createMathTraceLogger>> | null = null;

  try {
    traceLogger = await createMathTraceLogger({
      userId: session.user.id,
      prompt: payload.prompt,
      resolvedConfig: resolved,
    });

    await traceLogger.recordPrompt(payload.prompt);

    const evaluationStartedAt = Date.now();
    const answer = evaluatePrompt(payload.prompt);
    const evaluationDuration = Date.now() - evaluationStartedAt;
    const evaluatorToolId = 'builtin:math-expression-evaluator';

    await traceLogger.recordToolInvocation(
      evaluatorToolId,
      {
        expression: payload.prompt,
        result: answer,
      },
      { durationMs: evaluationDuration },
    );

    await traceLogger.recordVerification(
      {
        expression: payload.prompt,
        success: answer !== null,
        result: answer,
        strategy: 'deterministic-evaluation',
      },
      { toolId: evaluatorToolId },
    );

    await traceLogger.recordModelResponse({
      answer,
      explanation:
        answer !== null
          ? `${payload.prompt} = ${answer}`
          : 'Expression could not be evaluated safely.',
    });

    await traceLogger.completeSuccess({ result: answer });

    return Response.json(
      {
        ok: true,
        result: {
          prompt: payload.prompt,
          answer,
        },
        traceId: traceLogger.id,
        config: publicConfig,
        rateLimit: {
          remaining: rateLimit.remaining,
          windowMs: 60_000,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    if (traceLogger) {
      try {
        await traceLogger.recordError(error);
      } catch (loggingError) {
        console.error('Failed to record math trace error event', loggingError);
      }

      try {
        await traceLogger.completeError(error);
      } catch (finalizeError) {
        console.error('Failed to finalize math trace after error', finalizeError);
      }
    }

    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }
}
