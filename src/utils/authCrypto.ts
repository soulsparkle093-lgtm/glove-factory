// Web Crypto utilities for PBKDF2 password hashing and SHA-256 OTP hashing.
// Never logs plaintext OTPs or passwords to console.

const getCrypto = (): Crypto => {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    return window.crypto;
  }
  if (typeof globalThis !== 'undefined' && (globalThis as any).crypto?.subtle) {
    return (globalThis as any).crypto;
  }
  throw new Error('Secure Web Crypto API is not available in this browser.');
};

const toHex = (bytes: ArrayBuffer | Uint8Array): string => {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
};

export const generateSaltHex = (byteLength = 16): string => {
  const cryptoApi = getCrypto();
  const buf = new Uint8Array(byteLength);
  cryptoApi.getRandomValues(buf);
  return toHex(buf);
};

export const hashPasswordPBKDF2 = async (
  password: string,
  saltHex?: string
): Promise<{ hash: string; salt: string }> => {
  const cryptoApi = getCrypto();
  const salt = saltHex || generateSaltHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(salt),
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return { hash: toHex(derivedBits), salt };
};

export const verifyPasswordPBKDF2 = async (
  password: string,
  expectedHash: string,
  saltHex: string
): Promise<boolean> => {
  if (!expectedHash || !saltHex) return false;
  const { hash } = await hashPasswordPBKDF2(password, saltHex);
  if (hash.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) {
    diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
};

export const generateSixDigitOtp = (): string => {
  const cryptoApi = getCrypto();
  const buf = new Uint32Array(1);
  cryptoApi.getRandomValues(buf);
  const code = (buf[0] % 900000) + 100000;
  return String(code);
};

export const hashOtpSha256 = async (email: string, otp: string, nonce: string): Promise<string> => {
  const cryptoApi = getCrypto();
  const enc = new TextEncoder();
  const payload = `${email.trim().toLowerCase()}::${otp.trim()}::${nonce}`;
  const digest = await cryptoApi.subtle.digest('SHA-256', enc.encode(payload));
  return toHex(digest);
};

export const sha256Hex = async (value: string): Promise<string> => {
  const cryptoApi = getCrypto();
  const enc = new TextEncoder();
  const digest = await cryptoApi.subtle.digest('SHA-256', enc.encode(value));
  return toHex(digest);
};

export const validateStrongPassword = (password: string): string | null => {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least 1 uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least 1 lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least 1 number.';
  }
  return null;
};

export const normalizeEmail = (email: string): string => (email || '').trim().toLowerCase();

export const emailToDocKey = (email: string): string =>
  encodeURIComponent(normalizeEmail(email)).replace(/\./g, '%2E');
