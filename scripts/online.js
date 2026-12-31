// Locks a GitHub key with the two passwords and publishes the locked copy, so both people can sign in online.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { checkPassword } from '../src/auth.js';
import { lockKey } from '../src/locked-key.js';

const repo = process.env.MEALS_REPO ?? 'geoff-maddock/meals-for-two-data';
const root = fileURLToPath(new URL('..', import.meta.url));
const stop = (why) => { console.error(`\n${why}`); process.exit(1); };
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const ask = (q) => new Promise((done) => {
  rl.question(q, (a) => { rl._writeToOutput = rl.constructor.prototype._writeToOutput; process.stdout.write('\n'); done(a.trim()); });
  rl._writeToOutput = () => {}; // typed and pasted secrets don't show
});

const { users } = JSON.parse(readFileSync(process.env.MEALS_CONFIG ?? `${root}config.local.json`, 'utf8'));
const token = await ask(`Paste the GitHub key for ${repo} (it won’t show): `);
if (!token.startsWith('github_pat_')) stop('That isn’t a fine-grained key. It should start with github_pat_.');
const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' };
const file = await fetch(`https://api.github.com/repos/${repo}/contents/meals.json`, { headers });
if (!file.ok) stop(`GitHub answered ${file.status}. Check that the key is for ${repo} and that Contents is set to Read and write.`);
const others = await (await fetch('https://api.github.com/user/repos?visibility=private&per_page=100', { headers })).json();
if (Array.isArray(others) && others.some((r) => r.full_name !== repo)) stop(`That key can reach other private repositories. Make one for only ${repo}.`);
// Saving an unused file is the only sure way to know the key can write.
const { sha } = await fetch(`https://api.github.com/repos/${repo}/contents/key-check.txt`, { headers }).then((r) => (r.ok ? r.json() : {}));
const write = await fetch(`https://api.github.com/repos/${repo}/contents/key-check.txt`, { method: 'PUT', headers, body: JSON.stringify({ message: 'Check the key', content: btoa(new Date().toISOString()), sha }) });
if (!write.ok) stop('The key can read but not save. Set Contents to Read and write.');

const locks = [];
for (const u of users) {
  const password = await ask(`${u.name}’s password (it won’t show): `);
  if (!checkPassword(password, u.password)) stop('That password didn’t match. Nothing was changed.');
  locks.push(await lockKey(password, { token, user: u.id }));
}
rl.close();
writeFileSync(`${root}public/key.json`, `${JSON.stringify({ repo, locks }, null, 1)}\n`);
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'inherit' });
git('add', 'public/key.json');
git('commit', '-q', '-m', 'Update the locked key for the online app', '--', 'public/key.json');
git('push', '-q', 'origin', 'HEAD:main');
console.log('\nDone. Signing in online works in a minute or two.');
