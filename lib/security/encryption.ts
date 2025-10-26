import 'server-only';

import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended for GCM
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const BASE64_REGEX = /^[A-Za-z0-9+/=]+$/;

let cachedKey: Buffer | null = null;
let cachedSecret: string | null = null;

function isLikelyBase64(value: string) {
  return value.length > 0 && value.length % 4 === 0 && BASE64_REGEX.test(value);
}

function parseSecretKey(secret: string): Buffer {
  const trimmed = secret.trim();

  if (trimmed.length === 0) {
    throw new Error(
      'MATH_SECRET_KEY is defined but empty. Provide a 32-byte base64 string (e.g. `openssl rand -base64 32`).',
    );
  }

  if (isLikelyBase64(trimmed)) {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === KEY_LENGTH) {
      return decoded;
    }
  }

  const raw = Buffer.from(trimmed, 'utf8');
  if (raw.length === KEY_LENGTH) {
    return raw;
  }

  throw new Error(
    `MATH_SECRET_KEY must resolve to ${KEY_LENGTH} bytes. Provide a base64-encoded 32-byte string (e.g. \`openssl rand -base64 32\`). Received ${raw.length} bytes.`,
  );
}

function getEncryptionKey(): Buffer {
  const secret = process.env.MATH_SECRET_KEY;

  if (!secret) {
    throw new Error(
      'MATH_SECRET_KEY environment variable is required for encrypting user secrets. Provide a base64-encoded 32-byte string (e.g. `openssl rand -base64 32`).',
    );
  }

  if (cachedKey && cachedSecret === secret) {
    return cachedKey;
  }

  const key = parseSecretKey(secret);
  cachedKey = key;
  cachedSecret = secret;
  return key;
}

export function encryptSecret(secret: string): Buffer {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('Cannot encrypt an empty secret.');
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, ciphertext]);
}

export function decryptSecret(payload: Buffer | Uint8Array): string {
  if (!payload || payload.length === 0) {
    throw new Error('Encrypted secret payload is empty.');
  }

  const buffer = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);

  if (buffer.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Encrypted secret payload is malformed.');
  }

  const iv = buffer.subarray(0, IV_LENGTH);
  const authTag = buffer.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskSecret(secret: string, visible = 4): string {
  if (!secret) {
    return '';
  }

  if (visible <= 0) {
    return '*'.repeat(secret.length);
  }

  if (secret.length <= 2) {
    return '*'.repeat(secret.length);
  }

  if (secret.length <= visible * 2) {
    const headLength = Math.min(visible, secret.length - 2);
    const head = secret.slice(0, headLength);
    const tail = secret.slice(-1);
    const maskedLength = Math.max(secret.length - (head.length + tail.length), 1);
    return `${head}${'*'.repeat(maskedLength)}${tail}`;
  }

  const head = secret.slice(0, visible);
  const tail = secret.slice(-visible);
  return `${head}${'*'.repeat(secret.length - (head.length + tail.length))}${tail}`;
}
