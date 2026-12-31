// Asks for the two names and passwords, and saves salted hashes in config.local.json, which git ignores.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../src/auth.js';

const path = process.env.MEALS_CONFIG ?? fileURLToPath(new URL('../config.local.json', import.meta.url));
const old = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const ask = async (q) => { process.stdout.write(q); return ((await lines.next()).value ?? '').trim(); };

const users = [];
for (const [i, which] of ['First', 'Second'].entries()) {
  const before = old?.users[i];
  const name = (await ask(`${which} person’s name${before ? ` (${before.name})` : ''}: `)) || before?.name;
  const password = await ask(`${name}’s password${before ? ' (leave empty to keep it)' : ''}: `);
  if (!name || (!password && !before)) { console.error('\nBoth a name and a password are needed.'); process.exit(1); }
  // Ids stay the same when a name changes, so history stays with the right person.
  users.push({ id: before?.id ?? `p${i + 1}`, name, password: password ? hashPassword(password) : before.password });
}
writeFileSync(path, `${JSON.stringify({ users, secret: old?.secret ?? randomBytes(32).toString('hex') }, null, 2)}\n`, { mode: 0o600 });
console.log(`\nSaved. Start the app with "npm start".`);
process.exit(0);
