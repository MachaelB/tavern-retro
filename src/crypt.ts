// Password-based decryption of JSON files that are stored encrypted in the repo.
// Format (written by scripts/crypt.mjs): AES-256-GCM, key from PBKDF2-SHA256.

export type Envelope = {
  encrypted: "tavern-v1";
  iter: number;
  salt: string; // base64
  iv: string; // base64
  ct: string; // base64 (ciphertext + GCM tag)
};

export function isEnvelope(x: unknown): x is Envelope {
  return !!x && typeof x === "object" && (x as Envelope).encrypted === "tavern-v1";
}

function b64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function keyFor(password: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
}

/** Throws if the password is wrong or the data was tampered with. */
export async function decryptJson<T>(env: Envelope, password: string): Promise<T> {
  const key = await keyFor(password, b64(env.salt), env.iter);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(env.iv) }, key, b64(env.ct));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

const SESSION_KEY = "tavern.passwords";

/** Passwords are kept for this browser tab only (sessionStorage), never in localStorage. */
export function rememberedPasswords(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function rememberPassword(pw: string): void {
  try {
    const list = rememberedPasswords().filter((p) => p !== pw);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify([pw, ...list].slice(0, 5)));
  } catch {
    /* ignore */
  }
}

/** Tries the remembered passwords; returns the decrypted data or null. */
export async function tryRemembered<T>(env: Envelope): Promise<T | null> {
  for (const pw of rememberedPasswords()) {
    try {
      return await decryptJson<T>(env, pw);
    } catch {
      /* next */
    }
  }
  return null;
}
