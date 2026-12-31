import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHosted } from '../src/hosted.js';
import { lockKey, openKey } from '../src/locked-key.js';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { dump } from '../src/snapshot.js';

const START = '2027-01-04', now = () => new Date('2027-01-03T12:00:00Z');
const SQL = await createRequire(import.meta.url)('../vendor/sql-wasm.js')({ wasmBinary: readFileSync(new URL('../vendor/sql-wasm.wasm', import.meta.url)) });
const people = [{ id: 'p1', name: 'Alex' }, { id: 'p2', name: 'Sam' }];
const keys = { repo: 'x/data', locks: [await lockKey('alex-test', { token: 't', user: 'p1' }, 10), await lockKey('sam-test', { token: 't', user: 'p2' }, 10)] };

async function pretendGitHub() {
  const db = openDb(':memory:');
  await createApp({ db, config: { users: people }, now });
  const files = new Map([['meals.json', { text: await dump(db, people), sha: 's0' }]]);
  const hub = { files, saves: 0, down: false, expired: false, answers: {} };
  hub.fetch = async (url, { method, body, headers }) => {
    if (hub.down) throw new TypeError('offline');
    const reply = (status, data = {}) => new Response(JSON.stringify(data), { status });
    if (hub.expired || headers.authorization !== 'Bearer t') return reply(401);
    const path = url.split('/contents/')[1], file = files.get(path);
    if (method === 'GET') return file ? reply(200, { sha: file.sha, content: Buffer.from(file.text).toString('base64') }) : reply(404);
    const b = JSON.parse(body);
    if (method === 'DELETE') { files.delete(path); return reply(200); }
    if (file && !b.sha) return reply(422);
    if (file?.sha !== b.sha) return reply(409);
    const sha = `s${++hub.saves}`, text = Buffer.from(b.content, 'base64').toString();
    files.set(path, { sha, text });
    if (path.startsWith('requests/')) files.set(path.replace('requests', 'results'), { sha, text: JSON.stringify({ results: Object.fromEntries(JSON.parse(text).urls.map((u) => [u, hub.answers[u]])) }) });
    return reply(file ? 200 : 201, { content: { sha } });
  };
  return hub;
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const device = (hub, storage = memory()) => createHosted({ SQL, keys, storage, fetch: hub.fetch, pause: async () => {}, now });
async function signedIn(hub, password) { const d = device(hub); assert.equal((await d.request('POST', '/api/login', { password })).status, 200); return d; }

test('a locked key opens only with its password', async () => {
  assert.deepEqual(await openKey('sam-test', keys.locks), { token: 't', user: 'p2' });
  assert.equal(await openKey('nope', keys.locks), null);
  assert.ok(!JSON.stringify(keys).includes('token'));
});

test('online visitors see starter recipes and nothing from the household', async () => {
  const hub = await pretendGitHub(), d = device(hub);
  assert.equal((await d.request('GET', '/api/recipes')).data.recipes.length, 24);
  assert.deepEqual((await d.request('GET', '/api/me')).data, { user: null, users: [] });
  assert.equal((await d.request('GET', `/api/ideas?start=${START}`)).data.picks.length, 9);
  assert.equal((await d.request('POST', '/api/pantry', { name: 'rice' })).status, 401);
  assert.equal((await d.request('POST', '/api/login', { password: 'nope' })).status, 401);
  assert.equal(hub.saves, 0);
});

test('two people editing at the same moment both keep their changes', async () => {
  const hub = await pretendGitHub(), [alex, sam] = [await signedIn(hub, 'alex-test'), await signedIn(hub, 'sam-test')];
  const all = await Promise.all([alex.request('POST', '/api/pantry', { name: 'rice' }), sam.request('POST', '/api/pantry', { name: 'eggs' }), alex.request('POST', '/api/shopping', { name: 'crème fraîche' }), sam.request('PUT', '/api/recipes/1/rating', { value: 1 })]);
  assert.deepEqual(all.map((r) => r.status), [200, 200, 200, 200]);
  const saved = JSON.parse(hub.files.get('meals.json').text).tables;
  assert.deepEqual(saved.pantry.map((p) => [p.key, p.updated_by]).sort(), [['egg', 'p2'], ['rice', 'p1']]);
  assert.equal(saved.shop_extra[0].name, 'crème fraîche');
  assert.equal(saved.ratings.length, 1);
});

test('reading saves nothing, except the week’s ideas once so both people see the same ones', async () => {
  const hub = await pretendGitHub(), [alex, sam] = [await signedIn(hub, 'alex-test'), await signedIn(hub, 'sam-test')];
  for (const p of ['recipes', 'pantry', `week?start=${START}`, `shopping?start=${START}`, 'activity']) assert.equal((await alex.request('GET', `/api/${p}`)).status, 200);
  assert.equal(hub.saves, 0);
  const mine = (await alex.request('GET', `/api/ideas?start=${START}`)).data.picks;
  assert.deepEqual((await sam.request('GET', `/api/ideas?start=${START}`)).data.picks, mine);
  assert.equal(hub.saves, 1);
});

test('a save that fails says so and is not shown as done', async () => {
  const hub = await pretendGitHub(), alex = await signedIn(hub, 'alex-test');
  hub.down = true;
  assert.match((await alex.request('POST', '/api/pantry', { name: 'rice' })).data.error, /reach GitHub/);
  hub.down = false;
  assert.deepEqual((await alex.request('GET', '/api/pantry')).data.items, []);
  assert.equal((await alex.request('POST', '/api/plan', { date: 'nope' })).status, 400);
  hub.expired = true;
  assert.match((await alex.request('POST', '/api/pantry', { name: 'rice' })).data.error, /expired/);
});

test('staying signed in and signing out', async () => {
  const hub = await pretendGitHub(), storage = memory(), d = device(hub, storage);
  await d.request('POST', '/api/login', { password: 'sam-test' });
  assert.equal((await device(hub, storage).request('GET', '/api/me')).data.user.name, 'Sam');
  await d.request('POST', '/api/logout');
  assert.equal((await d.request('GET', '/api/me')).data.user, null);
  assert.equal((await device(hub, storage).request('GET', '/api/me')).data.user, null);
});

test('recipe links are read by the job in the data repository', async () => {
  const hub = await pretendGitHub(), alex = await signedIn(hub, 'alex-test');
  const good = 'https://example.com/a', bad = 'https://example.com/b';
  hub.answers = { [good]: { draft: { title: 'Salmon Bowl Recipe', sourceUrl: good, servings: 2, minutes: 20, ingredients: ['2 salmon fillets'], steps: ['Roast.'], nutrition: null } }, [bad]: { error: 'The site answered with 403.' } };
  alex.warm([good, bad]);
  assert.equal((await alex.request('POST', '/api/ideas/link', { start: START, url: good })).data.title, 'Salmon Bowl');
  const refused = await alex.request('POST', '/api/ideas/link', { start: START, url: bad });
  assert.deepEqual([refused.status, /403/.test(refused.data.error)], [422, true]);
  assert.equal([...hub.files.keys()].filter((f) => f.startsWith('requests/')).length, 1);
  assert.equal((await alex.request('POST', '/api/ideas/link', { start: START, url: good })).data.known, true);
});

test('photos are saved as separate files and survive the other person saving first', async () => {
  const hub = await pretendGitHub(), [alex, sam] = [await signedIn(hub, 'alex-test'), await signedIn(hub, 'sam-test')];
  const data = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
  await sam.request('POST', '/api/pantry', { name: 'rice' });
  const { photo } = (await alex.request('PUT', '/api/recipes/1/photo', { data })).data;
  assert.ok(hub.files.has(`photos/${photo}.jpg`));
  const saved = JSON.parse(hub.files.get('meals.json').text).tables;
  assert.deepEqual([saved.recipes[0].photo, saved.pantry.length], [photo, 1]);
  await alex.request('PUT', '/api/recipes/1/photo', { data: null });
  assert.ok(!hub.files.has(`photos/${photo}.jpg`));
});
