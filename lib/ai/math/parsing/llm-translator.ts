import { createHash } from 'node:crypto';

import type { MathMode } from '@/lib/math/types';

import { MathParsingError, toParserIssue } from './errors';
import { buildParserPrompt, type ParserRole } from './prompts';
import { type MathAst, mathAstSchema } from './schemas';

const analyticalSeedCache = new Map<string, number>();

export interface LlmCompletionRequest {
  prompt: string;
  seed?: number;
  signal?: AbortSignal;
}

export interface LlmAdapter {
  complete: (request: LlmCompletionRequest) => Promise<string>;
}

export interface TranslateWithLlmOptions {
  input: string;
  llm: LlmAdapter;
  mode?: MathMode;
  normalized?: string | null;
  role?: ParserRole;
  signal?: AbortSignal;
}

export interface LlmTranslationResult {
  ast: MathAst;
  prompt: string;
  response: string;
  seed?: number;
}

export async function translateWithLlm({
  input,
  llm,
  mode,
  normalized,
  role,
  signal,
}: TranslateWithLlmOptions): Promise<LlmTranslationResult> {
  const prompt = buildParserPrompt({ input, normalized, role });
  const seed = mode === 'analytical' ? getAnalyticalSeed(normalized ?? input) : undefined;

  let response: string;

  try {
    response = await llm.complete({ prompt, seed, signal });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'LLM completion failed.';
    throw new MathParsingError('Failed to obtain LLM completion.', [
      toParserIssue('llm', message, input),
    ]);
  }

  const jsonPayload = extractJsonPayload(response);
  let parsed: unknown;

  try {
    parsed = JSON.parse(jsonPayload);
  } catch (error) {
    const details = error instanceof Error ? { message: error.message } : undefined;
    throw new MathParsingError('LLM response was not valid JSON.', [
      toParserIssue('llm', 'Unable to parse JSON from LLM response.', input, {
        response,
        ...details,
      }),
    ]);
  }

  const validation = mathAstSchema.safeParse(parsed);

  if (!validation.success) {
    throw new MathParsingError('LLM response did not match schema.', [
      toParserIssue('llm', 'LLM output failed schema validation.', input, {
        response,
        issues: validation.error.issues,
      }),
    ]);
  }

  return {
    ast: validation.data,
    prompt,
    response,
    seed,
  };
}

export function extractJsonPayload(response: string): string {
  const fenceMatch = response.match(/```json\s*([\s\S]*?)```/i);

  if (fenceMatch) {
    return fenceMatch[1].trim();
  }

  const fallbackFence = response.match(/```\s*([\s\S]*?)```/);

  if (fallbackFence) {
    return fallbackFence[1].trim();
  }

  return response.trim();
}

export function getAnalyticalSeed(input: string): number {
  const key = input.trim().toLowerCase();
  const cached = analyticalSeedCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const hash = createHash('sha256').update(key).digest();
  const seed = hash.readUInt32BE(0) || hash.readUInt32BE(4) || hash.readUInt32BE(8);
  analyticalSeedCache.set(key, seed);
  return seed;
}

export function clearAnalyticalSeedCache() {
  analyticalSeedCache.clear();
}
