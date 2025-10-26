import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import { resolveMathAgentConfig } from '@/lib/math/service';
import { runMathVerification, mathReasoningStepsSchema } from '@/lib/ai/math/verification';
import { getMathVerificationRunById } from '@/lib/db/queries';
import { ZodError } from 'zod';
import {
  recomputeVerificationRequestSchema,
  type RecomputeVerificationRequest,
} from './schema';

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

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  let payload: RecomputeVerificationRequest;

  try {
    const json = await request.json();
    payload = recomputeVerificationRequestSchema.parse(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:math', message).toResponse();
    }

    return new ChatSDKError('bad_request:math').toResponse();
  }

  const resolved = resolveMathAgentConfig(session.user.id, payload.overrides);

  let steps = payload.steps ?? null;
  let contextId = payload.contextId ?? null;

  if (!steps && payload.runId) {
    const existingRun = await getMathVerificationRunById({ id: payload.runId });

    if (!existingRun) {
      return new ChatSDKError('bad_request:math', 'Verification run not found').toResponse();
    }

    try {
      steps = mathReasoningStepsSchema.parse(existingRun.stepsDefinition ?? []);
    } catch (error) {
      return new ChatSDKError('bad_request:math', 'Stored verification payload is invalid').toResponse();
    }

    if (!contextId) {
      contextId = existingRun.contextId ?? null;
    }
  }

  if (!steps) {
    return new ChatSDKError('bad_request:math', 'Verification steps are required').toResponse();
  }

  const verification = await runMathVerification({
    steps,
    mode: resolved.mode,
    userId: session.user.id,
    contextId,
    source: 'math-agent:manual-recompute',
    persist: payload.persist ?? true,
  });

  return Response.json(
    {
      ok: true,
      verification,
      config: toPublicConfig(resolved),
    },
    { status: 200 },
  );
}
