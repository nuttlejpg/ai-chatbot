import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import {
  resolveLlmConfigWithOverrides,
} from '@/lib/llm-config/service';
import type { LlmConfigInput, ResolvedLlmConfigPublic } from '@/lib/llm-config/types';
import { ZodError } from 'zod';
import { llmConfigUpdateSchema } from '../schema';

function normalizeOverrides(input: unknown): LlmConfigInput {
  if (!input || typeof input !== 'object') {
    return {};
  }

  const candidate = input as Record<string, unknown>;
  if ('overrides' in candidate && candidate.overrides) {
    return normalizeOverrides(candidate.overrides);
  }

  return llmConfigUpdateSchema.parse(candidate);
}

function buildModelsUrl(baseUrl: string) {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return `${trimmed}/models`;
}

function redactHeaders(headers: Headers) {
  const redacted: Record<string, string> = {};

  headers.forEach((value, key) => {
    const lower = key.toLowerCase();

    if (lower === 'authorization' || lower.includes('api-key')) {
      redacted[key] = 'REDACTED';
      return;
    }

    redacted[key] = value;
  });

  return redacted;
}

function toPublicResolved(resolved: ResolvedLlmConfigPublic) {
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

function logOutboundRequest(details: {
  method: string;
  url: string;
  headers: Record<string, string>;
}) {
  if (process.env.NODE_ENV === 'test') {
    return;
  }

  console.info('[llm-config:test] outbound request', details);
}

function logOutboundResponse(details: {
  url: string;
  status: number;
}) {
  if (process.env.NODE_ENV === 'test') {
    return;
  }

  console.info('[llm-config:test] response received', details);
}

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:auth').toResponse();
  }

  if (session.user.type === 'guest') {
    return new ChatSDKError('forbidden:llm-config').toResponse();
  }

  let overrides: LlmConfigInput;

  try {
    const json = await request.json();
    overrides = normalizeOverrides(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:llm-config', message).toResponse();
    }

    return new ChatSDKError('bad_request:llm-config').toResponse();
  }

  const { resolved, public: resolvedPublic } = resolveLlmConfigWithOverrides(
    session.user.id,
    overrides,
  );

  const url = buildModelsUrl(resolved.baseUrl);
  const headers = new Headers({ Accept: 'application/json' });

  if (resolved.apiKey) {
    headers.set('Authorization', `Bearer ${resolved.apiKey}`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    logOutboundRequest({
      method: 'GET',
      url,
      headers: redactHeaders(headers),
    });

    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      logOutboundResponse({ url, status: response.status });
      const cause = `Provider responded with status ${response.status}`;
      return new ChatSDKError('bad_request:llm-config', cause).toResponse();
    }

    logOutboundResponse({ url, status: response.status });

    return Response.json(
      {
        ok: true,
        status: response.status,
        resolved: toPublicResolved(resolvedPublic),
      },
      { status: 200 },
    );
  } catch (error) {
    clearTimeout(timeout);
    const cause = error instanceof Error ? error.message : 'Unknown error';
    return new ChatSDKError('bad_request:llm-config', cause).toResponse();
  }
}
