export type MathMode = 'default' | 'analytical';

export type ValueSource = 'default' | 'env' | 'user' | 'request';

export type TemperatureSource = ValueSource | 'derived';

export interface MathConfigInput {
  baseUrl?: string | null;
  model?: string | null;
  mode?: MathMode | null;
  temperature?: number | null;
  apiKey?: string | null;
}

export interface StoredMathConfig {
  baseUrl?: string | null;
  model?: string | null;
  mode?: MathMode | null;
  temperature?: number | null;
  encryptedKey?: string | null;
  keyPreview?: string | null;
  updatedAt: Date;
}

export interface MathConfigPreview {
  baseUrl: string | null;
  model: string | null;
  mode: MathMode | null;
  temperature: number | null;
  hasKey: boolean;
  keyPreview: string | null;
}

export interface ResolvedMathConfig {
  baseUrl: string;
  model: string;
  mode: MathMode;
  temperature: number;
  apiKey: string | null;
  keySource: ValueSource | 'none';
  sources: {
    baseUrl: ValueSource;
    model: ValueSource;
    mode: ValueSource;
    temperature: TemperatureSource;
  };
}

export interface ResolvedMathConfigPublic {
  baseUrl: string;
  model: string;
  mode: MathMode;
  temperature: number;
  hasKey: boolean;
  keySource: ValueSource | 'none';
  sources: {
    baseUrl: ValueSource;
    model: ValueSource;
    mode: ValueSource;
    temperature: TemperatureSource;
  };
}

export interface MathConfigResponse {
  environment: MathConfigPreview;
  user: MathConfigPreview;
  resolved: ResolvedMathConfigPublic;
}

export type MathRateLimitScope = 'user' | 'session';

export interface MathRateLimitCounters {
  remaining: number;
  limit: number;
}

export interface MathRateLimitState {
  allowed: boolean;
  remaining: number;
  retryAfter: number;
  scope?: MathRateLimitScope;
  user: MathRateLimitCounters;
  session: MathRateLimitCounters | null;
}
