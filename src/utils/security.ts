// =========================================================================
// Security Utilities: Web Crypto PBKDF2-SHA256 Hashing, Rate Limiter,
// Input Sanitization & Safe URL Verification
// =========================================================================

const PBKDF2_ITERATIONS = 120_000;
const HASH_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Constant-time byte array comparison to prevent timing side-channels.
 */
export function constantTimeEqualHex(a: string, b: string): boolean {
  const bytesA = hexToBytes(a);
  const bytesB = hexToBytes(b);
  if (bytesA.length === 0 || bytesA.length !== bytesB.length) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/**
 * Derives a salted PBKDF2-SHA256 hash using the browser's Web Crypto API.
 * Used exclusively for optional secondary verification PINs (never plaintext).
 */
export async function hashSecretPBKDF2(
  secret: string,
  existingSaltHex?: string
): Promise<{ hashHex: string; saltHex: string }> {
  const encoder = new TextEncoder();
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret.trim()),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    HASH_BITS
  );

  return {
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
    saltHex: bytesToHex(saltBytes),
  };
}

export async function verifySecretPBKDF2(
  candidateSecret: string,
  storedHashHex?: string,
  storedSaltHex?: string
): Promise<boolean> {
  if (!candidateSecret.trim() || !storedHashHex || !storedSaltHex) return false;
  try {
    const { hashHex } = await hashSecretPBKDF2(candidateSecret, storedSaltHex);
    return constantTimeEqualHex(hashHex, storedHashHex);
  } catch {
    return false;
  }
}

/**
 * Normalizes an email address for deterministic Firestore document keys.
 */
export function normalizeEmailKey(email: string): string {
  return (email || "").trim().toLowerCase();
}

/**
 * Basic email syntax guard aligned with Firestore blueprint validation.
 */
export function isValidEmailFormat(email: string): boolean {
  const clean = normalizeEmailKey(email);
  return clean.length >= 5 && clean.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/**
 * Safe URL guard blocking javascript:, vbscript:, and untrusted data: schemes.
 */
export function isSafeHttpUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Strips control characters and enforces maxLength boundaries matching Firestore rules.
 */
export function sanitizeBoundedText(input: unknown, maxLength: number): string {
  return String(input ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * In-memory progressive backoff limiter for sensitive PIN / verification actions.
 */
export class ActionRateLimiter {
  private failures = 0;
  private blockedUntil = 0;
  private readonly maxAttempts: number;
  private readonly baseCooldownMs: number;

  constructor(maxAttempts = 5, baseCooldownMs = 30_000) {
    this.maxAttempts = maxAttempts;
    this.baseCooldownMs = baseCooldownMs;
  }

  checkBlocked(): { blocked: boolean; remainingSeconds: number } {
    const now = Date.now();
    if (now < this.blockedUntil) {
      return {
        blocked: true,
        remainingSeconds: Math.ceil((this.blockedUntil - now) / 1000),
      };
    }
    return { blocked: false, remainingSeconds: 0 };
  }

  recordFailure(): { blocked: boolean; remainingSeconds: number; attemptsLeft: number } {
    this.failures += 1;
    if (this.failures >= this.maxAttempts) {
      const multiplier = Math.min(8, Math.pow(2, this.failures - this.maxAttempts));
      this.blockedUntil = Date.now() + this.baseCooldownMs * multiplier;
      return {
        blocked: true,
        remainingSeconds: Math.ceil((this.blockedUntil - Date.now()) / 1000),
        attemptsLeft: 0,
      };
    }
    return {
      blocked: false,
      remainingSeconds: 0,
      attemptsLeft: this.maxAttempts - this.failures,
    };
  }

  reset(): void {
    this.failures = 0;
    this.blockedUntil = 0;
  }
}
