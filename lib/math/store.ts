import type { StoredMathConfig } from './types';

const store = new Map<string, StoredMathConfig>();

export function getStoredMathConfig(userId: string): StoredMathConfig | null {
  return store.get(userId) ?? null;
}

export function upsertStoredMathConfig(
  userId: string,
  updates: Partial<StoredMathConfig>,
) {
  const existing = store.get(userId) ?? {
    updatedAt: new Date(),
  };

  const next: StoredMathConfig = {
    ...existing,
    ...updates,
    updatedAt: new Date(),
  };

  store.set(userId, next);
  return next;
}

export function clearStoredMathConfig(userId: string) {
  store.delete(userId);
}

export function clearAllStoredMathConfig() {
  store.clear();
}
