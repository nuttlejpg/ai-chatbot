import { z } from 'zod';
import { mathModeSchema, updateMathConfigSchema } from '../llm-config/schema';

export const mathSessionCreateSchema = z
  .object({
    problem: z.string().trim().min(1, 'problem is required'),
    mode: mathModeSchema.optional(),
    overrides: updateMathConfigSchema.optional(),
  })
  .strict();

export const mathSessionStepSchema = z
  .object({
    input: z.string().trim().min(1, 'input is required'),
    role: z.enum(['reasoning', 'verification']).optional(),
  })
  .strict();

export type MathSessionCreateInput = z.infer<typeof mathSessionCreateSchema>;
export type MathSessionStepInput = z.infer<typeof mathSessionStepSchema>;
