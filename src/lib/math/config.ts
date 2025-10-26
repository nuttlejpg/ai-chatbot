import { type MathEngineMode } from './engine/types';

const LANGGRAPH_ENABLED_RAW = process.env.LANGGRAPH_ENABLED ?? 'false';
export const LANGGRAPH_ENABLED =
  LANGGRAPH_ENABLED_RAW.toLowerCase() === 'true';

export const DEFAULT_MATH_MAX_STEPS = 15;

export function getMathMaxSteps(): number {
  const fromEnv = process.env.MATH_MAX_STEPS;

  if (!fromEnv) {
    return DEFAULT_MATH_MAX_STEPS;
  }

  const parsed = Number.parseInt(fromEnv, 10);

  if (Number.isNaN(parsed) || parsed <= 0) {
    return DEFAULT_MATH_MAX_STEPS;
  }

  return Math.min(parsed, 50);
}

const DEFAULT_ANALYTICAL_SEED = 1337;

export function resolveMathSeed(mode: MathEngineMode, seed?: number): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed;
  }

  if (mode === 'analytical') {
    return DEFAULT_ANALYTICAL_SEED;
  }

  return Math.floor(Math.random() * 10_000_000);
}
