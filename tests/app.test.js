import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { hashPassword, makeLimiter, makeSession, readSession } from '../src/auth.js';
import { isPublicAddress } from '../src/fetch-page.js';
import { STARTERS } from '../src/starters.js';
import { estimateNutrition, parseIngredient } from '../src/ingredients.js';

const START = '2027-01-04';
const config = { secret: 'test-secret', users: [{ id: 'p1', name: 'Alex', password: hashPassword('alex-test') }, { id: 'p2', name: 'Sam', password: hashPassword('sam-test') }] };

async function open(extra = {}) {
  const db = openDb(':memory:');
  const app = await createApp({ db, config, fetchPage: async () => { throw new Error('offline'); }, now: () => new Date('2027-01-03T12:00:00Z'), ...extra });
  const client = (cookie = '') => async (method, path, body, headers = { 'content-type': 'application/json' }) => {
    const res = await app(new Request(`http://localhost${path}`, { method, headers: { ...headers, cookie }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }), { ip: '1.1.1.1' });
    return { status: res.status, cookie: res.headers.get('set-cookie'), ...(await res.json()) };
  };
  const signIn = async (password) => client((await client()('POST', '/api/login', { password })).cookie.split(';')[0]);
  return { guest: client(), client, alex: await signIn('alex-test'), sam: await signIn('sam-test') };
}

test('guests can look but every change needs a login', async () => {
  const { guest } = await open();
  for (const path of ['/api/me', '/api/recipes', `/api/week?start=${START}`, `/api/shopping?start=${START}`, '/api/pantry', `/api/ideas?start=${START}`]) assert.equal((await guest('GET', path)).status, 200, path);
  for (const [method, path] of [['POST', '/api/recipes'], ['PUT', '/api/recipes/1'], ['DELETE', '/api/recipes/1'], ['PUT', '/api/recipes/1/rating'], ['POST', '/api/import'], ['POST', '/api/estimate'],
    ['POST', '/api/plan'], ['PATCH', '/api/plan/1'], ['DELETE', '/api/plan/1'], ['POST', '/api/eaten'], ['DELETE', '/api/eaten/1'], ['POST', '/api/ideas/shuffle'], ['PUT', '/api/avoid'],
    ['POST', '/api/shopping'], ['PATCH', '/api/shopping/1'], ['DELETE', '/api/shopping/1'], ['PUT', '/api/shopping/state'], ['POST', '/api/shopping/finish'], ['POST', '/api/pantry'], ['PATCH', '/api/pantry'],
    ['DELETE', '/api/pantry'], ['GET', '/api/activity']]) assert.equal((await guest(method, path)).status, 401, `${method} ${path}`);
});

test('each password signs in its own person, and forged or old cookies do not work', async () => {
  const { alex, sam, client, guest } = await open();
  assert.equal((await alex('GET', '/api/me')).user.name, 'Alex');
  assert.equal((await sam('GET', '/api/me')).user.name, 'Sam');
  assert.equal((await guest('POST', '/api/login', { password: 'nope' })).status, 401);
  assert.equal((await client('meals=p1.9999999999.forged')('GET', '/api/me')).user, null);
  assert.equal(readSession(makeSession('p1', 's', 0), 's'), null);
  assert.equal(JSON.stringify(await guest('GET', '/api/me')).includes('password'), false);
});

test('repeated wrong passwords are slowed down', async () => {
  const { guest } = await open({ limiter: makeLimiter({ tries: 3 }) });
  for (let i = 0; i < 3; i++) assert.equal((await guest('POST', '/api/login', { password: 'x' })).status, 401);
  assert.equal((await guest('POST', '/api/login', { password: 'alex-test' })).status, 429);
});

test('edits that are not JSON are refused', async () => {
  const { alex } = await open();
  assert.equal((await alex('POST', '/api/pantry', { name: 'rice' }, { 'content-type': 'text/plain' })).status, 415);
});

test('plan, shop, and put away', async () => {
  const { alex, sam } = await open();
  const { id } = await alex('POST', '/api/recipes', { title: 'Beans and greens', servings: 2, ingredients: ['1 can white beans', '4 cups kale', '1 tbsp olive oil'], steps: ['Cook.'], slots: ['dinner'] });
  await alex('POST', '/api/plan', { date: '2027-01-05', slot: 'dinner', recipeId: id, servings: 4 });
  await sam('POST', '/api/pantry', { name: 'olive oil' });
  await sam('POST', '/api/shopping', { name: 'paper towels' });
  let list = (await alex('GET', '/api/shopping?start=2027-01-07')).items; // any day finds its week
  const item = (key) => list.find((i) => i.key === key);
  assert.equal(item('white bean').amount, '2 cans');
  assert.equal(item('kale').amount, '8 cups');
  assert.equal(item('olive oil').have, true);
  assert.equal(item('paper towel').addedBy, 'Sam');
  await alex('PUT', '/api/shopping/state', { start: START, key: 'kale', state: 'checked' });
  assert.equal((await alex('POST', '/api/shopping/finish', { start: START })).moved, 1);
  list = (await alex('GET', `/api/shopping?start=${START}`)).items;
  assert.equal(item('kale').have, true);
  assert.equal(item('white bean').have, false);
  const kale = (await alex('GET', '/api/pantry')).items.find((p) => p.key === 'kale');
  assert.deepEqual([kale.place, kale.updatedBy], ['fridge', 'Alex']);
  await alex('PATCH', '/api/pantry', { key: 'kale', low: true });
  list = (await alex('GET', `/api/shopping?start=${START}`)).items;
  assert.equal(item('kale').have, false);
});

test('meals eaten are recorded per person and hidden from guests', async () => {
  const { alex, sam, guest } = await open();
  const recipe = (await alex('GET', '/api/recipes')).recipes[0];
  const { id } = await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId: recipe.id });
  await alex('POST', '/api/eaten', { planId: id, servings: 2 });
  await alex('POST', '/api/eaten', { planId: id });
  await sam('POST', '/api/eaten', { date: START, slot: 'snack', title: 'Apple', nutrition: { kcal: 95 } });
  const { eaten } = await sam('GET', `/api/week?start=${START}`);
  assert.deepEqual(eaten.map((e) => [e.user, e.nutrition.kcal]), [['p1', recipe.nutrition.kcal * 2], ['p2', 95]]);
  assert.equal((await sam('DELETE', `/api/eaten/${eaten[0].id}`)).status, 403);
  assert.deepEqual((await guest('GET', `/api/week?start=${START}`)).eaten, []);
});

test('copied instructions are hidden from guests, and the link is not', async () => {
  const { alex, guest } = await open();
  const { id } = await alex('POST', '/api/recipes', { title: 'From a site', sourceUrl: 'https://example.com/r', servings: 2, ingredients: ['1 egg'], steps: ['Secret step'], notes: 'ours' });
  const seen = (await guest('GET', '/api/recipes')).recipes.find((r) => r.id === id);
  assert.deepEqual([seen.steps, seen.stepsHidden, seen.notes, seen.sourceUrl], [[], true, '', 'https://example.com/r']);
  assert.deepEqual((await alex('GET', '/api/recipes')).recipes.find((r) => r.id === id).steps, ['Secret step']);
});

test('bad input is refused with a reason', async () => {
  const { alex } = await open();
  for (const [path, body] of [['/api/recipes', { title: '', servings: 2, ingredients: [] }], ['/api/recipes', { title: 'x', servings: 0, ingredients: [] }],
    ['/api/recipes', { title: 'x', servings: 1, ingredients: [], sourceUrl: 'javascript:alert(1)' }], ['/api/plan', { title: 'x', date: '2027-02-31', slot: 'dinner' }], ['/api/plan', { title: 'x', date: START, slot: 'brunch' }]]) {
    const res = await alex('POST', path, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(res.error);
  }
  assert.equal((await alex('POST', '/api/import', { url: 'https://example.com' })).status, 422);
});

test('ideas stay put for the week, follow tastes, and respect the won’t-eat list', async () => {
  const { alex, sam, guest } = await open();
  const first = await guest('GET', `/api/ideas?start=${START}`);
  assert.equal(first.picks.length, 9);
  assert.deepEqual((await alex('GET', `/api/ideas?start=${START}`)).picks, first.picks);
  assert.equal(new Set(first.picks.map((p) => p.recipeId)).size, 9);
  const all = (await alex('GET', '/api/recipes')).recipes;
  const cod = all.find((r) => r.title.startsWith('Cod')), pork = all.find((r) => r.title.startsWith('Gingery pork'));
  for (const who of [alex, sam]) await who('PUT', `/api/recipes/${cod.id}/rating`, { value: 1 });
  await sam('PUT', `/api/recipes/${pork.id}/rating`, { value: -1 });
  for (let i = 0; i < 6; i++) {
    const { picks } = await alex('POST', '/api/ideas/shuffle', { start: START });
    assert.ok(picks.find((p) => p.recipeId === cod.id)?.reasons.includes('You both like it'));
    assert.ok(!picks.some((p) => p.recipeId === pork.id));
  }
  await alex('PUT', '/api/avoid', { words: ['fish', 'nuts', 'eggs'] });
  for (let i = 0; i < 6; i++) {
    const { picks } = await alex('POST', '/api/ideas/shuffle', { start: START });
    const foods = picks.flatMap((p) => all.find((r) => r.id === p.recipeId).ingredients).map((l) => parseIngredient(l).food?.name);
    for (const f of ['salmon', 'white fish', 'tuna', 'egg', 'walnut', 'pistachio', 'almond', 'peanut butter']) assert.ok(!foods.includes(f), f);
  }
});

test('starter recipes read cleanly and have believable numbers', () => {
  for (const s of STARTERS) {
    const { perServing: n, skipped } = estimateNutrition(s.ingredients, s.servings);
    assert.deepEqual(skipped, [], s.title);
    assert.ok(n.kcal > 200 && n.kcal < 850 && n.protein >= 10, `${s.title}: ${JSON.stringify(n)}`);
  }
});

test('recipe import only reaches the public web', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '172.20.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0']) assert.equal(isPublicAddress(a), false, a);
  for (const a of ['8.8.8.8', '2606:4700::1111']) assert.equal(isPublicAddress(a), true, a);
});
