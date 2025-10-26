import { z } from 'zod';
import { updateMathConfigSchema } from '../llm-config/schema';
import { mathReasoningStepsSchema } from '@/lib/ai/math/verification';

export const mathAgentRequestSchema = z
  .object({
    prompt: z.string().min(1, 'prompt is required'),
    overrides: updateMathConfigSchema.optional(),
    steps: mathReasoningStepsSchema.optional(),
    contextId: z.string().min(1).optional(),
  })
  .strict();

export type MathAgentRequest = z.infer<typeof mathAgentRequestSchema>;
