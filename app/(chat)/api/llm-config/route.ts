import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import type { MathConfigInput } from '@/lib/math/types';
import { updateMathConfig } from '@/lib/math/service';
import {
  getLlmConfigState,
  updateLlmConfig,
  type LlmConfigState,
} from '@/lib/llm-config/service';
import type {
  LlmConfigInput,
  LlmConfigPreview,
  ResolvedLlmConfigPublic,
} from '@/lib/llm-config/types';
import { ZodError } from 'zod';
import { llmConfigUpdateSchema } from './schema';

function serializePreview(preview: LlmConfigPreview) {
  return {
    provider: preview.provider,
    baseUrl: preview.baseUrl,
    model: preview.model,
    temperature: preview.temperature,
    maxTokens: preview.maxTokens,
    seed: preview.seed,
    hasKey: preview.hasKey,
    keyPreview: preview.keyPreview,
    createdAt: preview.createdAt ? preview.createdAt.toISOString() : null,
    updatedAt: preview.updatedAt ? preview.updatedAt.toISOString() : null,
  };
}

function serializeResolved(resolved: ResolvedLlmConfigPublic) {
  return {
    provider: resolved.provider,
    baseUrl: resolved.baseUrl,
    model: resolved.model,
    temperature: resolved.temperature,
    maxTokens: resolved.maxTokens,
    seed: resolved.seed,
    hasKey: resolved.keySource !== 'none',
    keySource: resolved.keySource,
    sources: resolved.sources,
  };
}

function serializeState(state: LlmConfigState) {
  return {
    user: serializePreview(state.user),
    resolved: serializeResolved(state.resolved),
  };
}

function extractMathUpdates(payload: ReturnType<typeof llmConfigUpdateSchema.parse>) {
  const updates: MathConfigInput = {};

  if (Object.prototype.hasOwnProperty.call(payload, 'baseUrl')) {
    updates.baseUrl = payload.baseUrl ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'model')) {
    updates.model = payload.model ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'temperature')) {
    updates.temperature = payload.temperature ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'apiKey')) {
    updates.apiKey = payload.apiKey ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'mode')) {
    updates.mode = payload.mode ?? undefined;
  }

  return updates;
}

export async function GET() {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:auth').toResponse();
  }

  if (session.user.type === 'guest') {
    return new ChatSDKError('forbidden:llm-config').toResponse();
  }

  const state = getLlmConfigState(session.user.id);

  return Response.json(serializeState(state), { status: 200 });
}

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:auth').toResponse();
  }

  if (session.user.type === 'guest') {
    return new ChatSDKError('forbidden:llm-config').toResponse();
  }

  let payload: ReturnType<typeof llmConfigUpdateSchema.parse>;

  try {
    const json = await request.json();
    payload = llmConfigUpdateSchema.parse(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:llm-config', message).toResponse();
    }

    return new ChatSDKError('bad_request:llm-config').toResponse();
  }

  const updates: LlmConfigInput = {};

  if (Object.prototype.hasOwnProperty.call(payload, 'baseUrl')) {
    updates.baseUrl = payload.baseUrl ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'model')) {
    updates.model = payload.model ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'temperature')) {
    updates.temperature = payload.temperature ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'maxTokens')) {
    updates.maxTokens = payload.maxTokens ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'seed')) {
    updates.seed = payload.seed ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'apiKey')) {
    updates.apiKey = payload.apiKey ?? null;
  }

  let state: LlmConfigState;

  try {
    state = updateLlmConfig(session.user.id, updates);
  } catch (error) {
    const cause = error instanceof Error ? error.message : undefined;
    return new ChatSDKError('bad_request:llm-config', cause).toResponse();
  }

  const mathUpdates = extractMathUpdates(payload);

  // Maintain backwards compatibility for math agent overrides when present.
  const hasMathOverrides = Object.values(mathUpdates).some(
    (value) => value !== undefined,
  );

  if (hasMathOverrides) {
    try {
      updateMathConfig(session.user.id, mathUpdates);
    } catch (error) {
      // Math overrides are best-effort for backwards compatibility.
      console.warn('Failed to apply math overrides from LLM config payload', {
        cause: error instanceof Error ? error.message : error,
      });
    }
  }

  return Response.json(serializeState(state), { status: 200 });
}
