export type ValueSource = 'default' | 'env' | 'user' | 'request';

export type KeySource = ValueSource | 'none';

export interface LlmConfigInput {
  baseUrl?: string | null;
  apiKey?: string | null;
  model?: string | null;
  temperature?: number | null;
  maxTokens?: number | null;
  seed?: number | null;
}

export interface StoredLlmConfig {
  baseUrl?: string | null;
  model?: string | null;
  temperature?: number | null;
  maxTokens?: number | null;
  seed?: number | null;
  encryptedKey?: string | null;
  keyPreview?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LlmConfigPreview {
  provider: string;
  baseUrl: string | null;
  model: string | null;
  temperature: number | null;
  maxTokens: number | null;
  seed: number | null;
  hasKey: boolean;
  keyPreview: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface ResolvedLlmConfig {
  provider: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number | null;
  seed: number | null;
  apiKey: string | null;
  keySource: KeySource;
  sources: {
    baseUrl: ValueSource;
    model: ValueSource;
    temperature: ValueSource;
    maxTokens: ValueSource;
    seed: ValueSource;
  };
}

export type ResolvedLlmConfigPublic = Omit<ResolvedLlmConfig, 'apiKey'>;

export interface LlmConfigState {
  user: LlmConfigPreview;
  resolved: ResolvedLlmConfigPublic;
}
