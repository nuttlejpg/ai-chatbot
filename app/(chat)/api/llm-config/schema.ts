import { z } from 'zod';

function sanitizeOptionalString(value: string | null | undefined) {
  if (value === undefined || value === null) {
    return value ?? null;
  }

  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function isValidUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (error) {
    return false;
  }
}

const optionalUrlSchema = z
  .union([z.string(), z.null()])
  .transform((value) => sanitizeOptionalString(value ?? undefined))
  .refine((value) => value === null || isValidUrl(value), {
    message: 'baseUrl must be a valid URL',
  })
  .optional();

const optionalModelSchema = z
  .union([z.string(), z.null()])
  .transform((value) => sanitizeOptionalString(value ?? undefined))
  .optional();

const optionalApiKeySchema = z
  .union([z.string(), z.null()])
  .transform((value) => sanitizeOptionalString(value ?? undefined))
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

const optionalMaxTokensSchema = z
  .union([z.number(), z.null()])
  .refine(
    (value) =>
      value === null ||
      (Number.isInteger(value) && value > 0 && value <= 256_000),
    {
      message: 'maxTokens must be a positive integer less than or equal to 256000',
    },
  )
  .optional();

const optionalSeedSchema = z
  .union([z.number(), z.null()])
  .refine(
    (value) =>
      value === null ||
      (Number.isInteger(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER),
    {
      message: 'seed must be a non-negative integer',
    },
  )
  .optional();

export const mathModeSchema = z.enum(['default', 'analytical']);

export const llmConfigUpdateSchema = z
  .object({
    baseUrl: optionalUrlSchema,
    apiKey: optionalApiKeySchema,
    model: optionalModelSchema,
    temperature: optionalTemperatureSchema,
    maxTokens: optionalMaxTokensSchema,
    seed: optionalSeedSchema,
    mode: mathModeSchema.optional(),
  })
  .strict();

export type LlmConfigUpdateSchema = z.infer<typeof llmConfigUpdateSchema>;
