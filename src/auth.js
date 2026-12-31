import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const DAY = 86400;
export const SESSION_DAYS = 60;

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function checkPassword(password, stored) {
  const [salt, hex] = stored.split(':');
  return timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hex, 'hex'));
}

const sign = (text, secret) => createHmac('sha256', secret).update(text).digest('base64url');

export function makeSession(userId, secret, now = Date.now()) {
  const body = `${userId}.${Math.floor(now / 1000) + SESSION_DAYS * DAY}`;
  return `${body}.${sign(body, secret)}`;
}

export function readSession(token, secret, now = Date.now()) {
  const [user, expires, mac] = String(token ?? '').split('.');
  if (!mac) return null;
  const good = Buffer.from(sign(`${user}.${expires}`, secret)), given = Buffer.from(mac);
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  return Number(expires) * 1000 > now ? user : null;
}

/** Slows down password guessing: a few wrong tries per address, then a wait. */
export function makeLimiter({ tries = 8, windowMs = 15 * 60_000, now = Date.now } = {}) {
  const failures = new Map();
  const recent = (key) => (failures.get(key) ?? []).filter((t) => now() - t < windowMs);
  return {
    blocked: (key) => recent(key).length >= tries,
    fail(key) {
      if (failures.size > 5000) for (const k of failures.keys()) if (!recent(k).length) failures.delete(k);
      failures.set(key, [...recent(key), now()]);
    },
    clear: (key) => failures.delete(key),
  };
}
