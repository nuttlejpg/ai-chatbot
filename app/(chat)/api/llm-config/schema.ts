import { z } from 'zod';

function toOptionalString(value: string | null | undefined) {
  if (value === undefined || value === null) {
    return value ?? null;
  }

  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function isValidUrl(value: string) {
  try {
    new URL(value);
    return true;
  } catch (error) {
    return false;
  }
}

const optionalUrlSchema = z
  .union([z.string(), z.null()])
  .transform((value) => toOptionalString(value ?? undefined))
  .refine((value) => value === null || isValidUrl(value), {
    message: 'baseUrl must be a valid URL',
  })
  .optional();

const optionalModelSchema = z
  .union([z.string(), z.null()])
  .transform((value) => toOptionalString(value ?? undefined))
  .optional();

const optionalApiKeySchema = z
  .union([z.string(), z.null()])
  .transform((value) => toOptionalString(value ?? undefined))
  .optional();

const optionalTemperatureSchema = z
  .union([z.number(), z.null()])
  .refine(
    (value) => value === null || (value >= 0 && value <= 2),
    {
      message: 'temperature must be between 0 and 2',
    },
  )
  .optional();

export const mathModeSchema = z
  .union([z.literal('analytical'), z.literal('exploratory'), z.literal('default')])
  .transform((value): 'analytical' | 'exploratory' =>
    value === 'default' ? 'exploratory' : value,
  );

export const updateMathConfigSchema = z
  .object({
    baseUrl: optionalUrlSchema,
    model: optionalModelSchema,
    mode: mathModeSchema.optional(),
    temperature: optionalTemperatureSchema,
    apiKey: optionalApiKeySchema,
  })
  .strict();

export type UpdateMathConfigSchema = z.infer<typeof updateMathConfigSchema>;
