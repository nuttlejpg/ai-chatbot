import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const MASK_CHARACTER = '•';

function deriveKey(secret: string) {
  return createHash('sha256').update(secret).digest();
}

function getSecret(secretOverride?: string) {
  const resolved = secretOverride ?? process.env.MATH_SECRET_KEY;

  if (!resolved || resolved.trim().length === 0) {
    throw new Error('MATH_SECRET_KEY is not defined');
  }

  return deriveKey(resolved);
}

export function encryptSecret(plainText: string, secretOverride?: string) {
  if (plainText.length === 0) {
    throw new Error('Cannot encrypt empty string');
  }

  const key = getSecret(secretOverride);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plainText, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${encrypted.toString('hex')}:${authTag.toString('hex')}`;
}

export function decryptSecret(encryptedText: string, secretOverride?: string) {
  const [ivHex, contentHex, tagHex] = encryptedText.split(':');

  if (!ivHex || !contentHex || !tagHex) {
    throw new Error('Encrypted value has an invalid format');
  }

  const key = getSecret(secretOverride);
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(contentHex, 'hex')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

export function maskSecret(secret: string | null | undefined) {
  if (!secret || secret.length === 0) {
    return '';
  }

  if (secret.length <= 4) {
    return MASK_CHARACTER.repeat(secret.length);
  }

  const prefix = secret.slice(0, 4);
  const suffix = secret.slice(-4);
  const maskedLength = Math.max(secret.length - 8, 4);

  return `${prefix}${MASK_CHARACTER.repeat(maskedLength)}${suffix}`;
}

export function hasEncryptionKey() {
  try {
    getSecret();
    return true;
  } catch (error) {
    return false;
  }
}
