import { z } from 'zod';

export const variableConstraintSchema = z.object({
  name: z.string().min(1),
  type: z.enum(['integer', 'float', 'boolean']).default('float'),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
});

export const algebraReasoningStepSchema = z.object({
  id: z.string().min(1),
  type: z.literal('algebra'),
  description: z.string().min(1),
  expression: z.string().min(1),
  expected: z.string().min(1),
  constraints: z.array(variableConstraintSchema).default([]),
  tolerance: z.number().positive().optional(),
  spotChecks: z.number().int().positive().optional(),
});

export const calculusReasoningStepSchema = z.object({
  id: z.string().min(1),
  type: z.literal('calculus'),
  calculusKind: z.literal('derivative'),
  description: z.string().min(1),
  expression: z.string().min(1),
  expected: z.string().min(1),
  variable: z.string().min(1),
  constraints: z.array(variableConstraintSchema).default([]),
  tolerance: z.number().positive().optional(),
  spotChecks: z.number().int().positive().optional(),
});

export const logicReasoningStepSchema = z.object({
  id: z.string().min(1),
  type: z.literal('logic'),
  description: z.string().min(1),
  expression: z.string().min(1),
  expected: z.string().min(1).optional(),
  constraints: z
    .array(
      variableConstraintSchema.extend({
        type: z.literal('boolean').default('boolean'),
      })
        .transform((constraint) => ({
          ...constraint,
          type: 'boolean' as const,
        })),
    )
    .default([]),
  spotChecks: z.number().int().positive().optional(),
});

export const mathReasoningStepSchema = z.discriminatedUnion('type', [
  algebraReasoningStepSchema,
  calculusReasoningStepSchema,
  logicReasoningStepSchema,
]);

export const mathReasoningStepsSchema = z.array(mathReasoningStepSchema);
