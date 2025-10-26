import { auth } from '@/app/(auth)/auth';
import { resolveCasAdapter } from '@/lib/ai/math/cas';
import type { CasEvaluateResult } from '@/lib/ai/math/cas';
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

function extractNumeric(result: CasEvaluateResult | null | undefined) {
  if (!result) {
    return null;
  }

  if (typeof result.numeric === 'number' && Number.isFinite(result.numeric)) {
    return result.numeric;
  }

  if (typeof result.raw === 'number' && Number.isFinite(result.raw)) {
    return result.raw;
  }

  if (typeof result.raw === 'string') {
    const parsed = Number.parseFloat(result.raw);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  if (typeof result.formatted === 'string') {
    const parsed = Number.parseFloat(result.formatted);
    if (Number.isFinite(parsed)) {
      return parsed;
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

  const rateLimit = trackMathRateLimit(session.user.id);

  if (!rateLimit.allowed) {
    return new ChatSDKError('rate_limit:math').toResponse();
  }

  const resolved = resolveMathAgentConfig(session.user.id, payload.overrides);
  const publicConfig = toPublicConfig(resolved);

  const casResolution = await resolveCasAdapter();
  let usedAdapter = casResolution.adapter;
  let evaluation: CasEvaluateResult | null = null;
  let casDegraded = casResolution.degraded;
  let fallbackUsed = false;

  try {
    evaluation = await casResolution.adapter.evaluate(payload.prompt);
  } catch (_error) {
    casDegraded = true;

    if (casResolution.fallback) {
      try {
        evaluation = await casResolution.fallback.evaluate(payload.prompt);
        usedAdapter = casResolution.fallback;
        fallbackUsed = true;
      } catch {
        evaluation = null;
      }
    }
  }

  const answer = extractNumeric(evaluation);

  const casInfo = {
    adapter: usedAdapter.id,
    degraded: casDegraded || fallbackUsed,
    fallback: casResolution.fallback?.id ?? null,
    source: casResolution.source,
    health: casResolution.health ?? null,
    fallbackUsed,
    failure: casResolution.failure ? casResolution.failure.message : null,
  };

  return Response.json(
    {
      ok: true,
      result: {
        prompt: payload.prompt,
        answer,
        cas: casInfo,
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
