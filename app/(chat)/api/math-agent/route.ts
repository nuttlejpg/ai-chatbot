import { auth } from '@/app/(auth)/auth';
import { runMathAgent } from '@/lib/ai/math/provider';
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

function extractSessionToken(request: Request) {
  const cookieHeader = request.headers.get('cookie');

  if (!cookieHeader) {
    return null;
  }

  const segments = cookieHeader.split(';').map((segment) => segment.trim());

  for (const segment of segments) {
    if (segment.length === 0) continue;

    const [name, ...rest] = segment.split('=');

    if (!name || rest.length === 0) continue;

    if (
      name === 'next-auth.session-token' ||
      name === '__Secure-next-auth.session-token'
    ) {
      const value = rest.join('=');

      try {
        return decodeURIComponent(value);
      } catch (error) {
        return value;
      }
    }
  }

  return null;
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

  const sessionToken = extractSessionToken(request);

  const rateLimit = trackMathRateLimit({
    userId: session.user.id,
    userType: session.user.type,
    sessionId: sessionToken,
  });

  if (!rateLimit.allowed) {
    const errorResponse = new ChatSDKError('rate_limit:math').toResponse();

    if (rateLimit.retryAfter > 0) {
      errorResponse.headers.set(
        'Retry-After',
        Math.ceil(rateLimit.retryAfter / 1000).toString(),
      );
    }

    return errorResponse;
  }

  const resolved = resolveMathAgentConfig(session.user.id, payload.overrides);
  const publicConfig = toPublicConfig(resolved);

  const mathResult = await runMathAgent({
    prompt: payload.prompt,
    config: resolved,
    userId: session.user.id,
    sessionId: sessionToken,
  });

  return Response.json(
    {
      ok: true,
      result: {
        prompt: payload.prompt,
        answer: mathResult.answer,
        reasoning: mathResult.reasoning,
        steps: mathResult.steps,
        confidence: mathResult.confidence,
        source: mathResult.source,
      },
      config: publicConfig,
      rateLimit: {
        remaining: rateLimit.remaining,
        retryAfter: rateLimit.retryAfter,
        scope: rateLimit.scope ?? null,
        user: rateLimit.user,
        session: rateLimit.session,
        windowMs: 60_000,
      },
    },
    { status: 200 },
  );
}
