import 'server-only';

import { ChatSDKError } from '@/lib/errors';
import { createMathLanguageModel } from '@/lib/llm/provider';
import {
  resolveLlmConfig,
  maskForLogging,
  type ResolvedLlmConfig,
} from '@/lib/llm/resolver';
import {
  enforceLlmRateLimit,
  type LlmRateLimitResult,
} from '@/lib/llm/rate-limit';

import type {
  MathConfigInput,
  MathMode,
  ResolvedMathConfigPublic,
} from './types';

const DEFAULT_MODE: MathMode = 'analytical';
const MAX_STEPS = 15;
const RENDER_KATEX = true;
const CAS_PROVIDER = 'mathjs';

function evaluatePrompt(prompt: string) {
  if (!/^[0-9+\-*/().\s]+$/.test(prompt)) {
    return null;
  }

  try {
    // eslint-disable-next-line no-new-func
    const evaluate = Function(`return (${prompt})`);
    const result = evaluate();
    return typeof result === 'number' && Number.isFinite(result)
      ? result
      : null;
  } catch (error) {
    return null;
  }
}

function toPublicConfig(resolved: ResolvedLlmConfig): ResolvedMathConfigPublic {
  return {
    baseUrl: resolved.baseUrl,
    model: resolved.model,
    mode: resolved.mode,
    temperature: resolved.temperature,
    maxTokens: resolved.maxTokens,
    seed: resolved.seed,
    hasKey: Boolean(resolved.apiKey),
    keySource: resolved.keySource,
    sources: resolved.sources,
  };
}

function buildTelemetry(resolved: ResolvedLlmConfig) {
  const debugProofTree = process.env.DEBUG_PROOF_TREE === 'true';

  return {
    ...maskForLogging(resolved),
    maxSteps: MAX_STEPS,
    renderKaTeX: RENDER_KATEX,
    cas: CAS_PROVIDER,
    debugProofTree,
  };
}

export interface ExecuteMathAgentParams {
  userId: string;
  prompt: string;
  overrides?: MathConfigInput;
  timestamp?: number;
}

export interface MathAgentExecutionResult {
  answer: number | null;
  config: ResolvedMathConfigPublic;
  rateLimit: LlmRateLimitResult;
  telemetry: ReturnType<typeof buildTelemetry>;
}

export async function executeMathAgent({
  userId,
  prompt,
  overrides,
  timestamp,
}: ExecuteMathAgentParams): Promise<MathAgentExecutionResult> {
  const requestMode = overrides?.mode ?? DEFAULT_MODE;

  const resolved = resolveLlmConfig({
    userId,
    mode: requestMode,
    override: overrides,
  });

  const rateLimit = await enforceLlmRateLimit({
    userId,
    apiKey: resolved.apiKey,
    baseUrl: resolved.baseUrl,
    timestamp,
  });

  if (!rateLimit.allowed) {
    throw new ChatSDKError('rate_limit:math');
  }

  // Instantiate the model to ensure downstream calls use the resolved configuration.
  void createMathLanguageModel(resolved);

  const answer = evaluatePrompt(prompt);
  const telemetry = buildTelemetry(resolved);

  return {
    answer,
    config: toPublicConfig(resolved),
    rateLimit,
    telemetry,
  };
}
