import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getAnalyticalSeed,
  mathAstSchema,
  parseMathInput,
  clearAnalyticalSeedCache,
} from '@/lib/ai/math/parsing';

const assumeSuccess = <T extends { ok: boolean }>(result: T) => {
  if (!result.ok) {
    throw new Error('Expected parse to succeed');
  }
  return result;
};

describe('math parsing subsystem', () => {
  beforeEach(() => {
    clearAnalyticalSeedCache();
  });

  it('parses algebraic equations via mathjs normalization', async () => {
    const input = 'x^2 + 2x + 1 = 0';
    const result = await parseMathInput(input);
    const success = assumeSuccess(result);

    expect(success.segments).toHaveLength(1);
    expect(success.segments[0].source).toBe('mathjs');
    expect(success.segments[0].normalized).toContain('2 * x');

    const ast = mathAstSchema.parse(success.ast);
    expect(ast.statements).toHaveLength(1);
    expect(ast.statements[0]?.kind).toBe('EquationStatement');
  });

  it('parses assumptions and goals from structured input', async () => {
    const input = 'Assume AB = AC; Goal: angle(B) = angle(C)';
    const result = await parseMathInput(input);
    const success = assumeSuccess(result);

    expect(success.segments.map((segment) => segment.source)).toEqual([
      'mathjs',
      'mathjs',
    ]);

    const ast = mathAstSchema.parse(success.ast);
    expect(ast.assumptions).toHaveLength(1);
    expect(ast.assumptions[0].statement.kind).toBe('EquationStatement');
    expect(ast.goals).toHaveLength(1);
    expect(ast.goals[0].statement.kind).toBe('EquationStatement');
  });

  it('falls back to rule-based logical parsing when appropriate', async () => {
    const input = 'forall x (P(x) -> Q(x))';
    const result = await parseMathInput(input);
    const success = assumeSuccess(result);

    expect(success.segments[0].source).toBe('logic');

    const ast = mathAstSchema.parse(success.ast);
    expect(ast.statements[0]?.kind).toBe('QuantifiedStatement');
  });

  it('parses LaTeX-like expressions after normalization', async () => {
    const input = '\\frac{1}{2}x^2 + y = 0';
    const result = await parseMathInput(input);
    const success = assumeSuccess(result);

    expect(success.segments[0].source).toBe('mathjs');

    const ast = mathAstSchema.parse(success.ast);
    expect(ast.statements[0]?.kind).toBe('EquationStatement');
  });

  it('leverages LLM fallback with analytical seed caching', async () => {
    const input = 'Demonstrate that the length of AC equals the length of AB.';

    const llmResponse = JSON.stringify({
      kind: 'MathAst',
      statement: {
        kind: 'EquationStatement',
        relation: '=',
        left: {
          kind: 'FunctionCall',
          name: 'length',
          args: [{ kind: 'Identifier', name: 'AC' }],
        },
        right: {
          kind: 'FunctionCall',
          name: 'length',
          args: [{ kind: 'Identifier', name: 'AB' }],
        },
      },
      statements: [],
      assumptions: [],
      goals: [],
    });

    const complete = vi.fn().mockResolvedValue(llmResponse);
    const result = await parseMathInput(input, {
      llm: { complete },
      mode: 'analytical',
    });

    const success = assumeSuccess(result);
    expect(success.segments[0].source).toBe('llm');

    const ast = mathAstSchema.parse(success.ast);
    expect(ast.statement?.kind).toBe('EquationStatement');

    expect(complete).toHaveBeenCalledTimes(1);
    const [[request]] = complete.mock.calls;
    expect(request.seed).toBe(getAnalyticalSeed(input));
  });

  it('caches analytical seeds deterministically', () => {
    const input = 'Simple cache example';
    const seedA = getAnalyticalSeed(input);
    const seedB = getAnalyticalSeed(input);
    expect(seedA).toBe(seedB);
  });
});
