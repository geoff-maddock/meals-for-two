// SQLite behind a small async interface. Cloudflare D1 offers the same three calls, so the app can move there later.
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from './schema.js';

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  return {
    all: async (sql, ...args) => db.prepare(sql).all(...args),
    get: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    run: async (sql, ...args) => { const r = db.prepare(sql).run(...args); return { id: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    close: () => db.close(),
  };
}
