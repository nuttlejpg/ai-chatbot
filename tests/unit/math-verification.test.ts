import { describe, expect, it } from 'vitest';
import { runMathVerification } from '@/lib/ai/math/verification';

function createDeterministicRandom(values: number[]) {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('math verification service', () => {
  it('verifies algebraic equivalence', async () => {
    const verification = await runMathVerification({
      steps: [
        {
          id: 'algebra-pass',
          type: 'algebra',
          description: 'Equivalent linear expressions',
          expression: '2 * (x + 3)',
          expected: '2 * x + 6',
          constraints: [{ name: 'x', type: 'integer', min: -3, max: 3 }],
          spotChecks: 3,
        },
      ],
      mode: 'analytical',
      random: createDeterministicRandom([0.2, 0.7, 0.4]),
      persist: false,
    });

    expect(verification.status).toBe('passed');
    expect(verification.blocked).toBe(false);
    expect(verification.steps[0].diagnostics.samples.length).toBe(3);
  });

  it('blocks analytical mode when a step fails verification', async () => {
    const verification = await runMathVerification({
      steps: [
        {
          id: 'algebra-fail',
          type: 'algebra',
          description: 'Incorrect simplification',
          expression: 'x + 4',
          expected: 'x + 5',
          constraints: [{ name: 'x', type: 'integer', min: 0, max: 2 }],
          spotChecks: 2,
        },
      ],
      mode: 'analytical',
      random: createDeterministicRandom([0.1, 0.4, 0.8]),
      persist: false,
    });

    expect(verification.status).toBe('failed');
    expect(verification.blocked).toBe(true);
    expect(verification.steps[0].status).toBe('failed');
    expect(verification.steps[0].escalation).toBe('critical');
  });

  it('marks exploratory failures as uncertain', async () => {
    const verification = await runMathVerification({
      steps: [
        {
          id: 'exploratory-fail',
          type: 'algebra',
          description: 'Exploratory mismatch',
          expression: 'x + 1',
          expected: 'x + 2',
          constraints: [{ name: 'x', type: 'integer', min: -1, max: 1 }],
          spotChecks: 2,
        },
      ],
      mode: 'exploratory',
      random: createDeterministicRandom([0.3, 0.6]),
      persist: false,
    });

    expect(verification.status).toBe('uncertain');
    expect(verification.blocked).toBe(false);
    expect(verification.steps[0].status).toBe('uncertain');
    expect(verification.steps[0].escalation).toBe('warning');
  });

  it('validates calculus derivatives numerically', async () => {
    const verification = await runMathVerification({
      steps: [
        {
          id: 'calc-pass',
          type: 'calculus',
          calculusKind: 'derivative',
          description: 'Derivative of cubic polynomial',
          expression: 'x ** 3',
          expected: '3 * x ** 2',
          variable: 'x',
          constraints: [{ name: 'x', type: 'float', min: -2, max: 2 }],
          spotChecks: 2,
        },
      ],
      mode: 'analytical',
      random: createDeterministicRandom([0.1, 0.9, 0.4]),
      persist: false,
    });

    expect(verification.status).toBe('passed');
    expect(verification.steps[0].diagnostics.samples.every((sample) => sample.delta !== undefined)).toBe(true);
  });

  it('evaluates logical equivalence using boolean constraints', async () => {
    const verification = await runMathVerification({
      steps: [
        {
          id: 'logic-fail',
          type: 'logic',
          description: 'De Morgan counter example',
          expression: '!(p && q)',
          expected: '!p && !q',
          constraints: [
            { name: 'p', type: 'boolean' },
            { name: 'q', type: 'boolean' },
          ],
          spotChecks: 4,
        },
      ],
      mode: 'exploratory',
      random: createDeterministicRandom([0.1, 0.8, 0.3, 0.7]),
      persist: false,
    });

    expect(verification.status).toBe('uncertain');
    expect(verification.steps[0].status).toBe('uncertain');
    expect(verification.steps[0].diagnostics.samples.length).toBeGreaterThan(0);
  });
});
