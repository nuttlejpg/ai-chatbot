import { auth } from '@/app/(auth)/auth';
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

  return Response.json(
    {
      ok: true,
      result: {
        prompt: payload.prompt,
        answer: evaluatePrompt(payload.prompt),
      },
      config: publicConfig,
      rateLimit: {
        remaining: rateLimit.remaining,
        windowMs: 60_000,
      },
    },
    { status: 200 },
  );
}
