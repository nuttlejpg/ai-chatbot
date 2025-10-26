import 'server-only';

import { createHash } from 'node:crypto';
import { generateObject, wrapLanguageModel, extractReasoningMiddleware } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModelV2Middleware } from '@ai-sdk/provider';
import { z } from 'zod';
import { isTestEnvironment } from '@/lib/constants';
import type { ResolvedMathConfig } from '@/lib/math/types';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const REASONING_TAG = 'think';
const LOCAL_REASONING_NOTE =
  'Expression evaluated deterministically without calling the remote math provider.';

const mathResultSchema = z.object({
  answer: z.union([z.number(), z.string()]).optional(),
  reasoning: z.string().optional(),
  steps: z.array(z.string()).optional(),
  confidence: z.number().min(0).max(1).optional(),
});

const reasoningDirective =
  'Before returning your JSON answer, think through the problem inside <think>...</think> tags so your reasoning can be extracted separately.';

const reasoningTagMiddleware: LanguageModelV2Middleware = {
  middlewareVersion: 'v2',
  transformParams: async ({ params }) => {
    if (!params || typeof params !== 'object') {
      return { system: reasoningDirective };
    }

    if (typeof params.system === 'string') {
      if (params.system.includes(reasoningDirective)) {
        return params;
      }

      const system = params.system.trim();
      return {
        ...params,
        system: system.length > 0 ? `${system}\n\n${reasoningDirective}` : reasoningDirective,
      };
    }

    return {
      ...params,
      system: reasoningDirective,
    };
  },
};

export interface MathProviderSettings {
  baseURL: string;
  apiKey: string | null;
}

export interface MathAgentRunOptions {
  prompt: string;
  config: ResolvedMathConfig;
  userId: string;
  sessionId?: string | null;
}

export interface MathAgentResult {
  answer: number | null;
  reasoning: string | null;
  steps: string[];
  confidence: number | null;
  source: 'openai' | 'local';
}

export function resolveMathProviderSettings(
  config: ResolvedMathConfig,
): MathProviderSettings {
  const envBaseUrl =
    process.env.MATH_AGENT_OPENAI_BASE_URL?.trim() ||
    process.env.OPENAI_BASE_URL?.trim() ||
    null;
  const envApiKey =
    process.env.MATH_AGENT_OPENAI_API_KEY?.trim() ||
    process.env.OPENAI_API_KEY?.trim() ||
    null;

  const baseURL = config.baseUrl?.trim() || envBaseUrl || DEFAULT_OPENAI_BASE_URL;
  const apiKey = config.apiKey?.trim() || envApiKey || null;

  return { baseURL, apiKey };
}

export function createDeterministicSeed({
  userId,
  sessionId,
  prompt,
}: {
  userId: string;
  sessionId?: string | null;
  prompt: string;
}): number {
  const hash = createHash('sha256');
  hash.update(userId);
  hash.update('|');
  hash.update(sessionId ?? '');
  hash.update('|');
  hash.update(prompt);
  const digest = hash.digest('hex').slice(0, 8);
  return Number.parseInt(digest, 16);
}

export function evaluateExpression(prompt: string): number | null {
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

function normalizeAnswer(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return null;
    }

    const parsed = Number.parseFloat(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function buildSystemPrompt(mode: ResolvedMathConfig['mode']) {
  const lines = [
    'You are a meticulous mathematical reasoning assistant. Provide concise, numerically precise answers.',
    'Always return a JSON object that conforms to the provided schema. The `answer` field must be a number.',
  ];

  if (mode === 'analytical') {
    lines.push('Prefer exact arithmetic, avoid unnecessary rounding, and clearly document symbolic steps.');
  }

  lines.push('Ensure any scratch work appears inside <think>...</think> tags before emitting the JSON object.');

  return lines.join(' ');
}

function buildUserPrompt(prompt: string) {
  return `Solve the following expression and provide the numeric result.\n${prompt}`;
}

function createMathLanguageModel(settings: MathProviderSettings, modelId: string) {
  const openai = createOpenAI({
    apiKey: settings.apiKey ?? undefined,
    baseURL: settings.baseURL,
  });

  const model = openai.languageModel(modelId);

  return wrapLanguageModel({
    model,
    middleware: [
      reasoningTagMiddleware,
      extractReasoningMiddleware({ tagName: REASONING_TAG, startWithReasoning: true }),
    ],
  });
}

export async function runMathAgent({
  prompt,
  config,
  userId,
  sessionId,
}: MathAgentRunOptions): Promise<MathAgentResult> {
  const settings = resolveMathProviderSettings(config);
  const seed = createDeterministicSeed({ userId, sessionId, prompt });

  if (!settings.apiKey) {
    const answer = evaluateExpression(prompt);
    return {
      answer,
      reasoning: answer !== null ? LOCAL_REASONING_NOTE : null,
      steps: [],
      confidence: answer !== null ? 1 : null,
      source: 'local',
    };
  }

  try {
    const model = createMathLanguageModel(settings, config.model);
    const { object, reasoning } = await generateObject({
      model,
      schema: mathResultSchema,
      system: buildSystemPrompt(config.mode),
      prompt: buildUserPrompt(prompt),
      temperature: config.temperature,
      seed,
    });

    const answer = normalizeAnswer(object?.answer);

    return {
      answer,
      reasoning: object?.reasoning ?? reasoning ?? null,
      steps: object?.steps ?? [],
      confidence: object?.confidence ?? null,
      source: 'openai',
    };
  } catch (error) {
    if (!isTestEnvironment) {
      console.error('Math provider error', error);
    }

    const answer = evaluateExpression(prompt);

    return {
      answer,
      reasoning: answer !== null ? LOCAL_REASONING_NOTE : null,
      steps: [],
      confidence: answer !== null ? 1 : null,
      source: 'local',
    };
  }
}

export const mathAgentStructuredResultSchema = mathResultSchema;
