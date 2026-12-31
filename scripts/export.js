// Writes everything in the local database as the JSON file the online version uses. Usage: node scripts/export.js out.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { dump } from '../src/snapshot.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const { users } = JSON.parse(readFileSync(process.env.MEALS_CONFIG ?? `${root}config.local.json`, 'utf8'));
const db = openDb(process.env.MEALS_DB ?? `${root}data/meals.db`);
writeFileSync(process.argv[2], await dump(db, users.map(({ id, name }) => ({ id, name }))), { mode: 0o600 });
db.close();
