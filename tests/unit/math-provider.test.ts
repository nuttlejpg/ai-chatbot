import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as openaiModule from '@ai-sdk/openai';
import * as aiModule from 'ai';
import {
  createDeterministicSeed,
  evaluateExpression,
  resolveMathProviderSettings,
  runMathAgent,
} from '@/lib/ai/math/provider';
import type { ResolvedMathConfig } from '@/lib/math/types';

describe('math provider', () => {
  const baseConfig: ResolvedMathConfig = {
    baseUrl: 'https://math.example/api',
    model: 'gpt-test',
    mode: 'default',
    temperature: 0.5,
    apiKey: null,
    keySource: 'default',
    sources: {
      baseUrl: 'default',
      model: 'default',
      mode: 'default',
      temperature: 'default',
    },
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    delete process.env.MATH_AGENT_OPENAI_API_KEY;
    delete process.env.MATH_AGENT_OPENAI_BASE_URL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_BASE_URL;
  });

  it('resolves provider settings with user overrides', () => {
    const config: ResolvedMathConfig = {
      ...baseConfig,
      baseUrl: 'https://user.math/api',
      apiKey: 'user-key',
      sources: {
        baseUrl: 'user',
        model: 'default',
        mode: 'default',
        temperature: 'default',
      },
      keySource: 'user',
    };

    process.env.MATH_AGENT_OPENAI_API_KEY = 'env-key';
    process.env.OPENAI_API_KEY = 'global-key';

    const settings = resolveMathProviderSettings(config);

    expect(settings.baseURL).toBe('https://user.math/api');
    expect(settings.apiKey).toBe('user-key');
  });

  it('falls back to math provider environment variables when config is missing secrets', () => {
    process.env.MATH_AGENT_OPENAI_API_KEY = 'math-env-key';
    process.env.MATH_AGENT_OPENAI_BASE_URL = 'https://custom.openai/v1';

    const settings = resolveMathProviderSettings(baseConfig);

    expect(settings.apiKey).toBe('math-env-key');
    expect(settings.baseURL).toBe('https://custom.openai/v1');
  });

  it('creates deterministic seeds from the same inputs', () => {
    const first = createDeterministicSeed({
      userId: 'user-1',
      sessionId: 'session-1',
      prompt: '1 + 2',
    });

    const second = createDeterministicSeed({
      userId: 'user-1',
      sessionId: 'session-1',
      prompt: '1 + 2',
    });

    const differentPrompt = createDeterministicSeed({
      userId: 'user-1',
      sessionId: 'session-1',
      prompt: '1 + 3',
    });

    expect(first).toBe(second);
    expect(first).not.toBe(differentPrompt);
  });

  it('evaluates expressions locally when no provider key is available', async () => {
    const result = await runMathAgent({
      prompt: '2 + 3 * 4',
      config: baseConfig,
      userId: 'user-42',
    });

    expect(result.source).toBe('local');
    expect(result.answer).toBe(14);
    expect(result.reasoning).toBeTruthy();
  });

  it('delegates to OpenAI when credentials are available', async () => {
    const languageModelMock = vi.fn().mockReturnValue({});

    vi.spyOn(openaiModule, 'createOpenAI').mockReturnValue(
      Object.assign(
        (modelId: string) => languageModelMock(modelId),
        {
          languageModel: (modelId: string) => languageModelMock(modelId),
        },
      ),
    );

    vi.spyOn(aiModule, 'generateObject').mockResolvedValue({
      object: {
        answer: '64',
        reasoning: 'Computed exact power.',
        steps: ['8 * 8'],
        confidence: 0.9,
      },
      reasoning: 'fallback reasoning',
    } as any);

    const config: ResolvedMathConfig = {
      ...baseConfig,
      apiKey: 'user-key',
      keySource: 'user',
    };

    const result = await runMathAgent({
      prompt: '8 * 8',
      config,
      userId: 'user-openai',
      sessionId: 'session-openai',
    });

    expect(languageModelMock).toHaveBeenCalledWith('gpt-test');
    expect(aiModule.generateObject).toHaveBeenCalledWith(
      expect.objectContaining({
        temperature: config.temperature,
        seed: expect.any(Number),
      }),
    );
    expect(result.source).toBe('openai');
    expect(result.answer).toBe(64);
    expect(result.steps).toEqual(['8 * 8']);
    expect(result.confidence).toBe(0.9);
  });

  it('returns null when expression cannot be evaluated locally', () => {
    expect(evaluateExpression('2 + unknown')).toBeNull();
  });
});
