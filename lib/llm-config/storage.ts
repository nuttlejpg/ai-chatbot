import type { StoredLlmConfig } from './types';

const store = new Map<string, StoredLlmConfig>();

function sanitizeUpdates(updates: Partial<StoredLlmConfig>) {
  const sanitized: Partial<StoredLlmConfig> = {};

  for (const [key, value] of Object.entries(updates) as Array<[
    keyof StoredLlmConfig,
    StoredLlmConfig[keyof StoredLlmConfig],
  ]>) {
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

export function getStoredLlmConfig(userId: string): StoredLlmConfig | null {
  return store.get(userId) ?? null;
}

export function upsertStoredLlmConfig(
  userId: string,
  updates: Partial<StoredLlmConfig>,
) {
  const sanitized = sanitizeUpdates(updates);
  const existing = store.get(userId);
  const now = new Date();

  if (!existing) {
    const created: StoredLlmConfig = {
      baseUrl: sanitized.baseUrl ?? null,
      model: sanitized.model ?? null,
      temperature: sanitized.temperature ?? null,
      maxTokens: sanitized.maxTokens ?? null,
      seed: sanitized.seed ?? null,
      encryptedKey: sanitized.encryptedKey ?? null,
      keyPreview: sanitized.keyPreview ?? null,
      createdAt: now,
      updatedAt: now,
    };

    store.set(userId, created);
    return created;
  }

  const next: StoredLlmConfig = {
    ...existing,
    ...sanitized,
    updatedAt: now,
  };

  store.set(userId, next);
  return next;
}

export function clearStoredLlmConfig(userId: string) {
  store.delete(userId);
}

export function clearAllStoredLlmConfig() {
  store.clear();
}
