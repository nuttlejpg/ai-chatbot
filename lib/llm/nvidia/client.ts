import crypto from 'node:crypto';

import type {
  LanguageModelV2CallOptions,
  LanguageModelV2FinishReason,
  LanguageModelV2StreamPart,
  LanguageModelV2Usage,
} from '@ai-sdk/provider';

const DEFAULT_ROOT_URL = 'https://integrate.api.nvidia.com';
const DEFAULT_V1_URL = `${DEFAULT_ROOT_URL}/v1`;

export interface NormalizedBaseUrls {
  root: string;
  v1: string;
}

function sanitizePath(pathname: string) {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') return '';
  const segments = trimmed.split('/').filter((segment) => segment.length > 0);
  return segments.length > 0 ? `/${segments.join('/')}` : '';
}

export function normalizeBaseUrl(input?: string | null): NormalizedBaseUrls {
  if (!input || input.trim().length === 0) {
    return { root: DEFAULT_ROOT_URL, v1: DEFAULT_V1_URL };
  }

  let url: URL;

  try {
    url = new URL(input);
  } catch (error) {
    throw new Error(`Invalid base URL: ${input}`);
  }

  const sanitizedPath = sanitizePath(url.pathname);
  let rootPath = sanitizedPath;

  if (sanitizedPath.endsWith('/v1')) {
    rootPath = sanitizedPath.slice(0, -3);
    if (rootPath.endsWith('/')) {
      rootPath = rootPath.slice(0, -1);
    }
  }

  const trimmedRoot = rootPath ? rootPath.slice(1) : '';
  const root = trimmedRoot ? `${url.origin}/${trimmedRoot}` : url.origin;
  const v1 = joinUrl(root, 'v1');

  return { root, v1 };
}

export type EndpointKind =
  | 'chat'
  | 'completion'
  | 'responses'
  | 'llama-chat'
  | 'llama-completion';

export interface EndpointDefinition {
  kind: EndpointKind;
  path: string;
}

const PRIMARY_ENDPOINTS: Array<EndpointDefinition> = [
  { kind: 'chat', path: '/chat/completions' },
  { kind: 'completion', path: '/completions' },
  { kind: 'responses', path: '/responses' },
];

const LLAMA_ENDPOINTS: Array<EndpointDefinition> = [
  { kind: 'llama-chat', path: '/experimental/ls/inference/chat_completion' },
  { kind: 'llama-completion', path: '/experimental/ls/inference/completion' },
];

interface CapabilityCacheEntry {
  endpoint: EndpointKind;
  embeddingsSupported: boolean;
  modelsSupported: boolean;
  expiresAt: number;
}

const CAPABILITY_CACHE = new Map<string, CapabilityCacheEntry>();

interface RateLimitBucket {
  timestamps: number[];
}

const RATE_LIMIT_BUCKETS = new Map<string, RateLimitBucket>();
const RATE_LIMIT_MAX_CALLS = 40;
const RATE_LIMIT_WINDOW_MS = 60_000;

function joinUrl(base: string, path: string) {
  if (!base.endsWith('/') && !path.startsWith('/')) {
    return `${base}/${path}`;
  }

  if (base.endsWith('/') && path.startsWith('/')) {
    return `${base}${path.slice(1)}`;
  }

  return `${base}${path}`;
}

function getCacheKey(userId: string, baseUrl: string) {
  const hash = crypto.createHash('sha1').update(baseUrl).digest('hex');
  return `${userId}:${hash}`;
}

export interface NvidiaNimRequestOptions {
  userId: string;
  baseUrl?: string | null;
  apiKey: string;
  useLlamaStack?: boolean;
  fetchImpl?: typeof fetch;
}

export interface NimChatRequestPayload {
  model: string;
  messages: Array<{ role: string; content: string }>;
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  stop?: Array<string>;
}

export interface NimCompletionRequestPayload {
  model: string;
  prompt: string;
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  stop?: Array<string>;
}

export interface NimModelSummary {
  id: string;
  object?: string;
  owned_by?: string;
  [key: string]: unknown;
}

export interface NimModelListResponse {
  data: Array<NimModelSummary>;
  object?: string;
}

export interface NimListModelsResult {
  models: Array<{ id: string; provider: 'nvidia_nim'; raw: NimModelSummary }>;
  supportsModelListing: boolean;
  embeddingsSupported: boolean;
}

export type NimErrorCode =
  | 'unauthorized'
  | 'route_missing'
  | 'rate_limit'
  | 'transient'
  | 'client';

export class NimAPIError extends Error {
  public code: NimErrorCode;
  public status: number;
  public retryAfter?: number;
  public responseBody?: unknown;

  constructor(code: NimErrorCode, status: number, message: string, retryAfter?: number, responseBody?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.responseBody = responseBody;
  }
}

function mapError(status: number, body?: unknown): NimAPIError {
  if (status === 401 || status === 403) {
    return new NimAPIError('unauthorized', status, 'Unauthorized');
  }

  if (status === 404 || status === 405) {
    return new NimAPIError('route_missing', status, 'Endpoint not available', undefined, body);
  }

  if (status === 429) {
    const retryAfter = typeof body === 'object' && body && 'retry_after' in body ? Number(body.retry_after) : undefined;
    return new NimAPIError('rate_limit', status, 'Rate limit exceeded', retryAfter, body);
  }

  if (status >= 500) {
    return new NimAPIError('transient', status, 'Transient service error', undefined, body);
  }

  return new NimAPIError('client', status, 'Request failed', undefined, body);
}

function trackRateLimit(userId: string) {
  const now = Date.now();
  const bucket = RATE_LIMIT_BUCKETS.get(userId) ?? { timestamps: [] };
  const filtered = bucket.timestamps.filter((timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS);

  if (filtered.length >= RATE_LIMIT_MAX_CALLS) {
    const retryAfter = RATE_LIMIT_WINDOW_MS - (now - filtered[0]);
    return { allowed: false, retryAfter };
  }

  filtered.push(now);
  bucket.timestamps = filtered;
  RATE_LIMIT_BUCKETS.set(userId, bucket);
  return { allowed: true };
}

interface PerformRequestOptions {
  endpoint: EndpointDefinition;
  urls: NormalizedBaseUrls;
  apiKey: string;
  payload: unknown;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}

async function performRequest({
  endpoint,
  urls,
  apiKey,
  payload,
  fetchImpl,
  signal,
}: PerformRequestOptions) {
  const base = endpoint.kind.startsWith('llama') ? urls.root : urls.v1;
  const url = joinUrl(base, endpoint.path);

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  return response;
}

function reorderEndpoints(
  base: Array<EndpointDefinition>,
  cached: CapabilityCacheEntry | null,
  includeLlamaStack: boolean,
) {
  const endpoints = [...base];
  if (includeLlamaStack) {
    endpoints.push(...LLAMA_ENDPOINTS);
  }

  if (!cached) {
    return endpoints;
  }

  const index = endpoints.findIndex((endpoint) => endpoint.kind === cached.endpoint);

  if (index <= 0) {
    return endpoints;
  }

  const [hit] = endpoints.splice(index, 1);
  endpoints.unshift(hit);
  return endpoints;
}

async function parseJsonSafe(response: Response) {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch (error) {
    return undefined;
  }
}

interface ChatStreamResult {
  stream: ReadableStream<LanguageModelV2StreamPart>;
  rawResponse: Response;
}

export class NvidiaNimClient {
  private readonly userId: string;
  private readonly urls: NormalizedBaseUrls;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly useLlamaStack: boolean;

  constructor({
    userId,
    baseUrl,
    apiKey,
    useLlamaStack = false,
    fetchImpl = fetch,
  }: NvidiaNimRequestOptions) {
    this.userId = userId;
    this.urls = normalizeBaseUrl(baseUrl);
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.useLlamaStack = useLlamaStack;
  }

  private trackRateLimit() {
    const rateLimit = trackRateLimit(this.userId);
    if (!rateLimit.allowed) {
      throw new NimAPIError(
        'rate_limit',
        429,
        'Per-user rate limit exceeded',
        Math.max(rateLimit.retryAfter ?? RATE_LIMIT_WINDOW_MS, 0),
      );
    }
  }

  private getCacheEntry() {
    const key = getCacheKey(this.userId, this.urls.v1);
    const entry = CAPABILITY_CACHE.get(key);
    if (entry && entry.expiresAt > Date.now()) {
      return entry;
    }

    if (entry) {
      CAPABILITY_CACHE.delete(key);
    }

    return null;
  }

  private setCacheEntry(update: Partial<CapabilityCacheEntry>) {
    const key = getCacheKey(this.userId, this.urls.v1);
    const current = CAPABILITY_CACHE.get(key) ?? {
      endpoint: 'chat',
      embeddingsSupported: false,
      modelsSupported: false,
      expiresAt: 0,
    };

    CAPABILITY_CACHE.set(key, {
      ...current,
      ...update,
      expiresAt: Date.now() + 60_000,
    });
  }

  private getEndpoints() {
    const cached = this.getCacheEntry();
    return reorderEndpoints(PRIMARY_ENDPOINTS, cached, this.useLlamaStack);
  }

  private rememberSuccessfulEndpoint(kind: EndpointKind) {
    this.setCacheEntry({ endpoint: kind });
  }

  private rememberModelListing(supported: boolean) {
    this.setCacheEntry({ modelsSupported: supported });
  }

  private rememberEmbeddings(supported: boolean) {
    this.setCacheEntry({ embeddingsSupported: supported });
  }

  public clearCapabilityCache() {
    const key = getCacheKey(this.userId, this.urls.v1);
    CAPABILITY_CACHE.delete(key);
  }

  public async listModels(): Promise<NimListModelsResult> {
    this.trackRateLimit();
    const response = await this.fetchImpl(joinUrl(this.urls.v1, '/models'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
      },
    });

    if (response.status === 404) {
      this.rememberModelListing(false);
      return { models: [], supportsModelListing: false, embeddingsSupported: await this.probeEmbeddings() };
    }

    if (!response.ok) {
      const body = await parseJsonSafe(response);
      throw mapError(response.status, body);
    }

    const json = (await response.json()) as NimModelListResponse;
    this.rememberModelListing(true);

    const models = Array.isArray(json.data)
      ? json.data.map((item) => ({ id: item.id, provider: 'nvidia_nim' as const, raw: item }))
      : [];

    const embeddingsSupported = await this.probeEmbeddings();

    return {
      models,
      supportsModelListing: true,
      embeddingsSupported,
    };
  }

  private async probeEmbeddings() {
    const cached = this.getCacheEntry();
    if (cached && typeof cached.embeddingsSupported === 'boolean') {
      return cached.embeddingsSupported;
    }

    try {
      const response = await this.fetchImpl(joinUrl(this.urls.v1, '/embeddings'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'placeholder',
          input: 'ping',
        }),
      });

      if (response.status === 404 || response.status === 405) {
        this.rememberEmbeddings(false);
        return false;
      }

      this.rememberEmbeddings(true);
      return true;
    } catch (error) {
      this.rememberEmbeddings(false);
      return false;
    }
  }

  private async handleResponse(
    endpoint: EndpointDefinition,
    response: Response,
    options: LanguageModelV2CallOptions,
  ): Promise<ChatStreamResult> {
    if (response.status === 404 || response.status === 405) {
      throw mapError(response.status);
    }

    if (!response.ok) {
      const body = await parseJsonSafe(response);
      throw mapError(response.status, body);
    }

    this.rememberSuccessfulEndpoint(endpoint.kind);

    if (!options.stream) {
      throw new Error('Non-streaming completions are not supported yet.');
    }

    const stream = this.createSseStream(endpoint.kind, response);

    return { stream, rawResponse: response };
  }

  private createSseStream(kind: EndpointKind, response: Response) {
    const reader = response.body?.getReader();

    if (!reader) {
      throw new Error('Streaming not supported by response body');
    }

    const textDecoder = new TextDecoder();

    let buffer = '';
    let messageId = crypto.randomUUID();
    let finished = false;

    const stream = new ReadableStream<LanguageModelV2StreamPart>({
      start: (controller) => {
        controller.enqueue({ type: 'stream-start', warnings: [] });
      },
      async pull(controller) {
        const { done, value } = await reader.read();

        if (done) {
          if (!finished) {
            controller.enqueue({
              type: 'finish',
              finishReason: 'stop',
              usage: EMPTY_USAGE,
            });
            finished = true;
          }
          controller.close();
          return;
        }

        buffer += textDecoder.decode(value, { stream: true });

        let separatorIndex;

        while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
          const rawEvent = buffer.slice(0, separatorIndex);
          buffer = buffer.slice(separatorIndex + 2);

          if (!rawEvent.trim()) continue;

          const event = parseSseEvent(rawEvent);

          if (event === null) continue;

          if (event.data === '[DONE]') {
            if (!finished) {
              controller.enqueue({
                type: 'finish',
                finishReason: 'stop',
                usage: EMPTY_USAGE,
              });
              finished = true;
            }
            controller.close();
            return;
          }

          try {
            const payload = JSON.parse(event.data);
            const parts = transformPayloadToStreamParts(payload, kind, messageId);
            for (const part of parts) {
              if (part.type === 'text-start') {
                messageId = part.id;
              }

              if (part.type === 'finish') {
                finished = true;
              }

              controller.enqueue(part);
            }
          } catch (error) {
            controller.enqueue({ type: 'raw', rawValue: event.data });
          }
        }
      },
      cancel() {
        reader.cancel();
      },
    });

    return stream;
  }

  public async streamChat({ payload, options }: { payload: unknown; options: LanguageModelV2CallOptions }) {
    this.trackRateLimit();

    const fetchImpl = this.fetchImpl;
    const endpoints = this.getEndpoints();
    const errors: NimAPIError[] = [];

    for (const endpoint of endpoints) {
      try {
        const response = await performRequest({
          endpoint,
          urls: this.urls,
          apiKey: this.apiKey,
          payload,
          fetchImpl,
          signal: options.signal,
        });

        const result = await this.handleResponse(endpoint, response, options);
        return result;
      } catch (error) {
        if (error instanceof NimAPIError) {
          if (error.code === 'route_missing') {
            errors.push(error);
            continue;
          }

          throw error;
        }

        throw error;
      }
    }

    if (errors.length > 0) {
      throw errors[errors.length - 1];
    }

    throw new NimAPIError('route_missing', 404, 'No supported endpoints available');
  }
}

interface ParsedSseEvent {
  event?: string;
  data: string;
}

function parseSseEvent(raw: string): ParsedSseEvent | null {
  const lines = raw.split('\n');
  const result: ParsedSseEvent = { data: '' };

  for (const line of lines) {
    if (line.startsWith(':')) {
      continue;
    }

    const separatorIndex = line.indexOf(':');

    if (separatorIndex === -1) {
      continue;
    }

    const field = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trimStart();

    if (field === 'event') {
      result.event = value;
    }

    if (field === 'data') {
      result.data = result.data ? `${result.data}\n${value}` : value;
    }
  }

  if (!result.data) {
    return null;
  }

  return result;
}

const EMPTY_USAGE: LanguageModelV2Usage = {
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
};

function mapFinishReason(reason: unknown): LanguageModelV2FinishReason {
  switch (reason) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'tool_calls':
    case 'tool-calls':
    case 'function_call':
      return 'tool-calls';
    case 'content_filter':
    case 'content-filter':
      return 'content-filter';
    case 'error':
      return 'error';
    default:
      return 'unknown';
  }
}

function transformPayloadToStreamParts(
  payload: any,
  kind: EndpointKind,
  fallbackMessageId: string,
): Array<LanguageModelV2StreamPart> {
  switch (kind) {
    case 'chat':
    case 'completion':
      return mapOpenAIChatDelta(payload, fallbackMessageId);
    case 'responses':
      return mapOpenAIResponsesDelta(payload, fallbackMessageId);
    case 'llama-chat':
    case 'llama-completion':
      return mapLlamaDelta(payload, fallbackMessageId);
    default:
      return [];
  }
}

function ensureMessageId(existing: string | undefined, fallback: string) {
  if (existing && existing.length > 0) {
    return existing;
  }

  return fallback;
}

function mapOpenAIChatDelta(payload: any, fallbackMessageId: string) {
  const parts: Array<LanguageModelV2StreamPart> = [];

  const choice = payload?.choices?.[0];
  if (!choice) {
    return parts;
  }

  const id = ensureMessageId(payload?.id, fallbackMessageId);

  if (choice.delta?.role === 'assistant') {
    parts.push({ type: 'text-start', id });
  }

  if (choice.delta?.content) {
    parts.push({ type: 'text-delta', id, delta: choice.delta.content });
  }

  if (choice.finish_reason) {
    parts.push({ type: 'text-end', id });
    parts.push({ type: 'finish', finishReason: choice.finish_reason, usage: payload?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 } });
  }

  return parts;
}

function mapOpenAIResponsesDelta(payload: any, fallbackMessageId: string) {
  const parts: Array<LanguageModelV2StreamPart> = [];
  const eventType = payload?.type ?? payload?.event;
  const id = ensureMessageId(payload?.id, fallbackMessageId);

  if (eventType === 'response.output_text.delta') {
    const text = payload?.delta ?? payload?.data;
    if (typeof text === 'string' && text.length > 0) {
      parts.push({ type: 'text-delta', id, delta: text });
    }
    return parts;
  }

  if (eventType === 'response.output_text.start') {
    parts.push({ type: 'text-start', id });
    return parts;
  }

  if (eventType === 'response.output_text.end') {
    parts.push({ type: 'text-end', id });
    return parts;
  }

  if (eventType === 'response.completed') {
    parts.push({ type: 'text-end', id });
    parts.push({ type: 'finish', finishReason: 'stop', usage: payload?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 } });
    return parts;
  }

  if (eventType === 'error') {
    parts.push({ type: 'error', error: payload });
    return parts;
  }

  return parts;
}

function mapLlamaDelta(payload: any, fallbackMessageId: string) {
  const parts: Array<LanguageModelV2StreamPart> = [];
  const id = ensureMessageId(payload?.id, fallbackMessageId);
  const choices = payload?.choices;

  if (!Array.isArray(choices) || choices.length === 0) {
    return parts;
  }

  const choice = choices[0];

  if (choice.delta?.content) {
    parts.push({ type: 'text-delta', id, delta: choice.delta.content });
  }

  if (choice.finish_reason) {
    parts.push({ type: 'text-end', id });
    parts.push({ type: 'finish', finishReason: choice.finish_reason, usage: payload?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 } });
  }

  return parts;
}
