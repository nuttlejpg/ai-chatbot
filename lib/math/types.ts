export type MathMode = 'default' | 'analytical';

export type ValueSource = 'default' | 'env' | 'user' | 'request';

export type TemperatureSource = ValueSource | 'derived';

export interface MathConfigInput {
  baseUrl?: string | null;
  model?: string | null;
  mode?: MathMode | null;
  temperature?: number | null;
  maxTokens?: number | null;
  seed?: number | null;
  apiKey?: string | null;
}

export interface StoredMathConfig {
  baseUrl?: string | null;
  model?: string | null;
  mode?: MathMode | null;
  temperature?: number | null;
  maxTokens?: number | null;
  seed?: number | null;
  encryptedKey?: string | null;
  keyPreview?: string | null;
  updatedAt: Date;
  lastUsedAt?: Date | null;
}

export interface MathConfigPreview {
  baseUrl: string | null;
  model: string | null;
  mode: MathMode | null;
  temperature: number | null;
  maxTokens: number | null;
  seed: number | null;
  hasKey: boolean;
  keyPreview: string | null;
}

export interface ResolvedMathConfig {
  baseUrl: string;
  model: string;
  mode: MathMode;
  temperature: number;
  maxTokens: number | null;
  seed: number | null;
  apiKey: string | null;
  keySource: ValueSource | 'none';
  sources: {
    baseUrl: ValueSource;
    model: ValueSource;
    mode: ValueSource;
    temperature: TemperatureSource;
    maxTokens: ValueSource;
    seed: ValueSource;
  };
}

export interface ResolvedMathConfigPublic {
  baseUrl: string;
  model: string;
  mode: MathMode;
  temperature: number;
  maxTokens: number | null;
  seed: number | null;
  hasKey: boolean;
  keySource: ValueSource | 'none';
  sources: {
    baseUrl: ValueSource;
    model: ValueSource;
    mode: ValueSource;
    temperature: TemperatureSource;
    maxTokens: ValueSource;
    seed: ValueSource;
  };
}

export interface MathConfigResponse {
  environment: MathConfigPreview;
  user: MathConfigPreview;
  resolved: ResolvedMathConfigPublic;
}

export interface MathRateLimitState {
  allowed: boolean;
  remaining: number;
  retryAfter: number;
}
