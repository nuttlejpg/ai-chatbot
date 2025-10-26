import { z } from 'zod';
import { mathReasoningStepsSchema } from '@/lib/ai/math/verification';
import { updateMathConfigSchema } from '../../llm-config/schema';

export const recomputeVerificationRequestSchema = z
  .object({
    runId: z.string().min(1).optional(),
    steps: mathReasoningStepsSchema.optional(),
    overrides: updateMathConfigSchema.optional(),
    contextId: z.string().min(1).optional(),
    persist: z.boolean().optional(),
  })
  .refine((value) => value.runId || (value.steps && value.steps.length > 0), {
    message: 'Either runId or steps must be provided',
    path: ['steps'],
  });

export type RecomputeVerificationRequest = z.infer<
  typeof recomputeVerificationRequestSchema
>;
