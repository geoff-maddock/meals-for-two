// SQLite behind a small async interface. Cloudflare D1 offers the same three calls, so the app can move there later.
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from './schema.js';

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  // Databases made before skipped meals and favorites were added.
  if (!db.prepare('PRAGMA table_info(eaten)').all().some((c) => c.name === 'kind')) {
    db.exec(`BEGIN; ALTER TABLE eaten ADD COLUMN kind TEXT NOT NULL DEFAULT 'ate'; ALTER TABLE eaten ADD COLUMN recipe_id INTEGER;
      UPDATE eaten SET recipe_id = (SELECT recipe_id FROM plan WHERE plan.id = eaten.plan_id); COMMIT;`);
  }
  if (!db.prepare('PRAGMA table_info(recipes)').all().some((c) => c.name === 'photo')) db.exec('ALTER TABLE recipes ADD COLUMN photo TEXT');
  if (!db.prepare('PRAGMA table_info(eaten)').all().some((c) => c.name === 'food')) db.exec('ALTER TABLE eaten ADD COLUMN food TEXT');
  return {
    all: async (sql, ...args) => db.prepare(sql).all(...args),
    get: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    run: async (sql, ...args) => { const r = db.prepare(sql).run(...args); return { id: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    close: () => db.close(),
  };
}
