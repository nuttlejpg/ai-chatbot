import 'server-only';

import { simulateReadableStream } from 'ai';
import { MockLanguageModelV2 } from 'ai/test';
import { createOpenAI } from '@ai-sdk/openai';

import { isTestEnvironment } from '@/lib/constants';

import type { ResolvedLlmConfig } from './resolver';

const testMathModel = new MockLanguageModelV2({
  doGenerate: async ({ prompt }) => ({
    rawCall: { rawPrompt: prompt ?? null, rawSettings: {} },
    finishReason: 'stop',
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    content: [
      {
        type: 'text',
        text: 'Test math response',
      },
    ],
    warnings: [],
  }),
  doStream: async () => ({
    stream: simulateReadableStream({
      chunkDelayInMs: 0,
      initialDelayInMs: 0,
      chunks: [
        { id: 'math', type: 'text-start' },
        { id: 'math', type: 'text-end' },
        {
          type: 'finish',
          finishReason: 'stop',
          usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        },
      ],
    }),
    rawCall: { rawPrompt: null, rawSettings: {} },
  }),
});

export function createMathLanguageModel(config: ResolvedLlmConfig) {
  if (isTestEnvironment) {
    return testMathModel;
  }

  const openai = createOpenAI({
    apiKey: config.apiKey,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
  });

  const settings: {
    temperature: number;
    maxTokens?: number;
    seed?: number;
  } = {
    temperature: config.temperature,
  };

  if (config.maxTokens !== null && config.maxTokens !== undefined) {
    settings.maxTokens = config.maxTokens;
  }

  if (config.seed !== null && config.seed !== undefined) {
    settings.seed = config.seed;
  }

  return openai.languageModel(config.model, settings);
}
