import { decryptSecret, encryptSecret, maskSecret } from '@/lib/math/encryption';

function getSecretOverride() {
  const override = process.env.LLM_SECRET_KEY ?? process.env.MATH_SECRET_KEY ?? null;
  if (!override || override.trim().length === 0) {
    return null;
  }
  return override;
}

function requireSecret() {
  const secret = getSecretOverride();
  if (!secret) {
    throw new Error('LLM_SECRET_KEY (or MATH_SECRET_KEY) is not defined');
  }
  return secret;
}

export function encryptLlmSecret(plainText: string) {
  const secret = requireSecret();
  return encryptSecret(plainText, secret);
}

export function decryptLlmSecret(encrypted: string) {
  const secret = requireSecret();
  return decryptSecret(encrypted, secret);
}

export function hasLlmEncryptionKey() {
  return Boolean(getSecretOverride());
}

export { maskSecret };
