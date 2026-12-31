// The key that can write to the data repository, locked with each person's password.
// This keeps honest people out. A short password can be guessed by someone who tries, so the key must reach nothing else.
const ROUNDS = 1_000_000;
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function lockFor(password, salt, rounds) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function lockKey(password, content, rounds = ROUNDS) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockFor(password, salt, rounds), new TextEncoder().encode(JSON.stringify(content)));
  return { salt: b64(salt), iv: b64(iv), rounds, data: b64(data) };
}

/** Returns what was locked, or null when the password opens none of them. */
export async function openKey(password, locks) {
  const tries = await Promise.all(locks.map(async (l) => {
    try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(l.iv) }, await lockFor(password, bytes(l.salt), l.rounds), bytes(l.data)))); } catch { return null; }
  }));
  return tries.find(Boolean) ?? null;
}
