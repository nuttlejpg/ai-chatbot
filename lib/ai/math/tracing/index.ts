import 'server-only';

import {
  appendMathAgentTraceEvent,
  createMathAgentTrace,
  finalizeMathAgentTrace,
  getMathAgentTraceWithEvents,
  type MathAgentTraceMetadata,
  type MathAgentTraceSeeds,
} from '@/lib/db/queries';
import type { MathAgentTrace, MathAgentTraceEvent } from '@/lib/db/schema';
import { maskSecret } from '@/lib/math/encryption';
import type { ResolvedMathConfig } from '@/lib/math/types';
import { ChatSDKError } from '@/lib/errors';

const SECRET_PATTERNS = [/sk[-_][A-Za-z0-9-]{4,}/gi, /pk[-_][A-Za-z0-9-]{4,}/gi];

function maskSecretsInString(value: string) {
  let nextValue = value;

  for (const pattern of SECRET_PATTERNS) {
    nextValue = nextValue.replace(pattern, (match) => maskSecret(match));
  }

  return nextValue;
}

function isSensitiveKey(key: string) {
  const normalised = key.toLowerCase();
  return (
    normalised.includes('apikey') ||
    normalised.includes('api_key') ||
    normalised.includes('secret') ||
    normalised.includes('token') ||
    normalised.endsWith('key')
  );
}

function redactStructure<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return maskSecretsInString(value) as T;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => redactStructure(entry)) as T;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(
      ([key, entryValue]) => {
        if (typeof entryValue === 'string' && isSensitiveKey(key)) {
          return [key, maskSecret(entryValue)];
        }

        return [key, redactStructure(entryValue)];
      },
    );

    return Object.fromEntries(entries) as T;
  }

  return value;
}

function toISOStringValue(value: Date | string | null | undefined) {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function buildTraceMetadata(
  resolved: ResolvedMathConfig,
): MathAgentTraceMetadata {
  return {
    config: {
      baseUrl: resolved.baseUrl,
      model: resolved.model,
      temperature: resolved.temperature,
      mode: resolved.mode,
      keySource: resolved.keySource,
      hasKey: Boolean(resolved.apiKey),
      keyPreview: resolved.apiKey ? maskSecret(resolved.apiKey) : null,
      sources: resolved.sources,
    },
  } satisfies MathAgentTraceMetadata;
}

function createSeed(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function resolveSeeds(seeds?: MathAgentTraceSeeds): MathAgentTraceSeeds {
  if (seeds) {
    return seeds;
  }

  return {
    request: createSeed('req'),
    evaluation: createSeed('eval'),
  } satisfies MathAgentTraceSeeds;
}

function normalizeError(error: unknown) {
  if (error instanceof ChatSDKError) {
    return {
      name: error.name,
      message: error.message,
      code: `${error.type}:${error.surface}`,
      cause: error.cause ?? null,
    };
  }

  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
    };
  }

  return {
    name: 'UnknownError',
    message: typeof error === 'string' ? error : JSON.stringify(error),
  };
}

function sanitizeTrace(trace: MathAgentTrace): SanitizedMathTrace {
  const { userId: _userId, metadata, seeds, toolIds, createdAt, updatedAt, completedAt, ...rest } = trace;

  return {
    ...rest,
    metadata: redactStructure(metadata ?? {}) as MathAgentTraceMetadata,
    seeds: redactStructure(seeds ?? {}) as MathAgentTraceSeeds,
    toolIds: Array.isArray(toolIds)
      ? (toolIds as string[]).map((tool) => String(tool))
      : [],
    createdAt: toISOStringValue(createdAt),
    updatedAt: toISOStringValue(updatedAt),
    completedAt: toISOStringValue(completedAt),
  } satisfies SanitizedMathTrace;
}

function sanitizeEvent(event: MathAgentTraceEvent): SanitizedMathTraceEvent {
  return {
    id: event.id,
    traceId: event.traceId,
    sequence: event.sequence,
    type: event.type,
    payload: redactStructure(event.payload),
    toolId: event.toolId ?? null,
    durationMs: event.durationMs ?? null,
    createdAt: toISOStringValue(event.createdAt),
  } satisfies SanitizedMathTraceEvent;
}

export type MathTraceEventType =
  | 'prompt'
  | 'model_response'
  | 'tool_invocation'
  | 'verification'
  | 'error';

interface MathTraceLoggerParams {
  trace: MathAgentTrace;
  metadata: MathAgentTraceMetadata;
  seeds: MathAgentTraceSeeds;
}

export class MathTraceLogger {
  private readonly trace: MathAgentTrace;
  private metadata: MathAgentTraceMetadata;
  private readonly seeds: MathAgentTraceSeeds;
  private readonly startedAt: number;
  private sequence = 0;
  private readonly toolIds = new Set<string>();
  private finalized = false;

  constructor({ trace, metadata, seeds }: MathTraceLoggerParams) {
    this.trace = trace;
    this.metadata = metadata;
    this.seeds = seeds;
    this.startedAt = Date.now();
  }

  get id() {
    return this.trace.id;
  }

  async recordPrompt(prompt: string) {
    await this.recordEvent('prompt', {
      prompt,
      seeds: this.seeds,
    });
  }

  async recordToolInvocation(
    toolId: string,
    input: unknown,
    options: { durationMs?: number } = {},
  ) {
    await this.recordEvent(
      'tool_invocation',
      {
        toolId,
        input,
      },
      {
        toolId,
        durationMs: options.durationMs,
      },
    );
  }

  async recordVerification(
    payload: unknown,
    options: { toolId?: string; durationMs?: number } = {},
  ) {
    await this.recordEvent(
      'verification',
      payload,
      {
        toolId: options.toolId ?? null,
        durationMs: options.durationMs,
      },
    );
  }

  async recordModelResponse(
    payload: unknown,
    options: { durationMs?: number } = {},
  ) {
    await this.recordEvent('model_response', payload, {
      durationMs: options.durationMs,
    });
  }

  async recordError(error: unknown, options: { toolId?: string } = {}) {
    const normalized = normalizeError(error);
    await this.recordEvent(
      'error',
      normalized,
      {
        toolId: options.toolId ?? null,
      },
    );
  }

  async completeSuccess(additionalMetadata: Record<string, unknown> = {}) {
    if (this.finalized) {
      return;
    }

    const mergedMetadata = redactStructure({
      ...this.metadata,
      outcome: {
        status: 'success',
        ...additionalMetadata,
      },
    }) as MathAgentTraceMetadata;

    this.metadata = mergedMetadata;

    await finalizeMathAgentTrace({
      traceId: this.trace.id,
      status: 'success',
      durationMs: this.getDuration(),
      toolIds: Array.from(this.toolIds),
      metadata: mergedMetadata,
      completedAt: new Date(),
    });

    this.finalized = true;
  }

  async completeError(error: unknown) {
    if (this.finalized) {
      return;
    }

    const normalized = normalizeError(error);

    const mergedMetadata = redactStructure({
      ...this.metadata,
      outcome: {
        status: 'error',
        error: normalized,
      },
    }) as MathAgentTraceMetadata;

    this.metadata = mergedMetadata;

    await finalizeMathAgentTrace({
      traceId: this.trace.id,
      status: 'error',
      durationMs: this.getDuration(),
      toolIds: Array.from(this.toolIds),
      metadata: mergedMetadata,
      completedAt: new Date(),
    });

    this.finalized = true;
  }

  private async recordEvent(
    type: MathTraceEventType,
    payload: unknown,
    options: { toolId?: string | null; durationMs?: number } = {},
  ) {
    if (this.finalized) {
      return;
    }

    const sanitizedPayload = redactStructure(payload);

    await appendMathAgentTraceEvent({
      traceId: this.trace.id,
      sequence: this.sequence,
      type,
      payload: sanitizedPayload,
      durationMs: options.durationMs ?? null,
      toolId: options.toolId ?? null,
      occurredAt: new Date(),
    });

    if (options.toolId) {
      this.toolIds.add(options.toolId);
    }

    this.sequence += 1;
  }

  private getDuration() {
    return Math.max(0, Date.now() - this.startedAt);
  }
}

interface CreateMathTraceLoggerOptions {
  userId: string;
  prompt: string;
  resolvedConfig: ResolvedMathConfig;
  seeds?: MathAgentTraceSeeds;
  traceId?: string;
}

export async function createMathTraceLogger({
  userId,
  prompt,
  resolvedConfig,
  seeds,
  traceId,
}: CreateMathTraceLoggerOptions) {
  const metadata = buildTraceMetadata(resolvedConfig);
  const resolvedSeeds = resolveSeeds(seeds);

  const trace = await createMathAgentTrace({
    userId,
    prompt,
    mode: resolvedConfig.mode,
    seeds: resolvedSeeds,
    metadata,
    traceId,
  });

  return new MathTraceLogger({
    trace,
    metadata,
    seeds: resolvedSeeds,
  });
}

export interface SanitizedMathTrace {
  id: string;
  prompt: string;
  mode: string;
  status: 'pending' | 'success' | 'error';
  durationMs: number | null;
  seeds: MathAgentTraceSeeds;
  toolIds: string[];
  metadata: MathAgentTraceMetadata;
  createdAt: string | null;
  updatedAt: string | null;
  completedAt: string | null;
}

export interface SanitizedMathTraceEvent {
  id: string;
  traceId: string;
  sequence: number;
  type: MathTraceEventType;
  payload: unknown;
  toolId: string | null;
  durationMs: number | null;
  createdAt: string | null;
}

export interface MathTraceSnapshot {
  trace: SanitizedMathTrace;
  events: SanitizedMathTraceEvent[];
}

export async function getMathTraceSnapshot({
  traceId,
  userId,
}: {
  traceId: string;
  userId: string;
}): Promise<MathTraceSnapshot> {
  const { trace, events } = await getMathAgentTraceWithEvents({ traceId, userId });

  return {
    trace: sanitizeTrace(trace),
    events: events.map((event) => sanitizeEvent(event)),
  };
}

export async function streamMathTraceAsSse({
  traceId,
  userId,
}: {
  traceId: string;
  userId: string;
}) {
  const snapshot = await getMathTraceSnapshot({ traceId, userId });
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(`event: trace\ndata: ${JSON.stringify(snapshot.trace)}\n\n`),
      );

      for (const event of snapshot.events) {
        controller.enqueue(
          encoder.encode(`event: trace-event\ndata: ${JSON.stringify(event)}\n\n`),
        );
      }

      controller.close();
    },
  });
}

export async function streamMathTraceAsJsonl({
  traceId,
  userId,
}: {
  traceId: string;
  userId: string;
}) {
  const snapshot = await getMathTraceSnapshot({ traceId, userId });
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          `${JSON.stringify({ type: 'trace', data: snapshot.trace })}\n`,
        ),
      );

      for (const event of snapshot.events) {
        controller.enqueue(
          encoder.encode(
            `${JSON.stringify({ type: 'event', data: event })}\n`,
          ),
        );
      }

      controller.close();
    },
  });
}
