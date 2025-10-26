import { z } from 'zod';

export const mathModeSchema = z.enum(['analytical', 'exploratory']);
export const mathEngineSchema = z.enum(['native', 'langgraph']);

export const startMathSessionSchema = z.object({
  problem: z.string().min(1, 'Problem is required'),
  mode: mathModeSchema.optional().default('analytical'),
  engine: mathEngineSchema.optional().default('native'),
  seed: z.number().int().optional(),
  maxSteps: z.number().int().positive().max(50).optional(),
});

export type StartMathSessionRequest = z.infer<typeof startMathSessionSchema>;

export const continueMathSessionSchema = z.object({
  sessionId: z.string().uuid(),
  engine: mathEngineSchema.optional(),
  resumeFromStep: z.number().int().min(0).optional(),
});

export type ContinueMathSessionRequest = z.infer<typeof continueMathSessionSchema>;
