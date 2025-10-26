import { z } from 'zod';
import { updateMathConfigSchema } from '../llm-config/schema';

export const mathAgentRequestSchema = z
  .object({
    prompt: z.string().min(1, 'prompt is required'),
    overrides: updateMathConfigSchema.optional(),
  })
  .strict();

export type MathAgentRequest = z.infer<typeof mathAgentRequestSchema>;
