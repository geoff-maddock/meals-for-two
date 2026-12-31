import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { filePhotos } from '../src/photos.js';
import * as auth from '../src/auth.js';
import { isPublicAddress } from '../src/fetch-page.js';
import { STARTERS } from '../src/starters.js';
import { estimateNutrition, parseIngredient } from '../src/ingredients.js';

const { hashPassword, makeLimiter, makeSession, readSession } = auth;
const START = '2027-01-04';
const config = { secret: 'test-secret', users: [{ id: 'p1', name: 'Alex', password: hashPassword('alex-test') }, { id: 'p2', name: 'Sam', password: hashPassword('sam-test') }] };

async function open(extra = {}) {
  const db = openDb(':memory:');
  const app = await createApp({ db, config, auth, limiter: makeLimiter(), photos: filePhotos(mkdtempSync(join(tmpdir(), 'photos-'))), fetchPage: async () => { throw new Error('offline'); }, now: () => new Date('2027-01-03T12:00:00Z'), ...extra });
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
  for (const [method, path] of [['POST', '/api/recipes'], ['PUT', '/api/recipes/1'], ['DELETE', '/api/recipes/1'], ['PUT', '/api/recipes/1/rating'], ['PUT', '/api/recipes/1/photo'], ['GET', `/api/photo/${'a'.repeat(24)}`], ['POST', '/api/import'], ['POST', '/api/estimate'],
    ['POST', '/api/plan'], ['PATCH', '/api/plan/1'], ['POST', '/api/busy'], ['PUT', '/api/busy/1'], ['DELETE', '/api/busy/1'], ['POST', '/api/eaten/all'], ['POST', '/api/eaten/away'], ['PUT', '/api/goals'], ['GET', '/api/nutrition'], ['DELETE', '/api/plan/1'], ['POST', '/api/eaten'], ['DELETE', '/api/eaten/1'], ['POST', '/api/ideas/shuffle'], ['POST', '/api/ideas/link'], ['DELETE', '/api/ideas/link'], ['PUT', '/api/avoid'],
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

test('a recipe link becomes a short recipe on the week’s ideas', async () => {
  const recipe = { '@type': 'Recipe', name: 'Best Salmon Bowl Recipe', recipeYield: '2', recipeIngredient: ['2 salmon fillets ($9)', '1 cup rice'], recipeInstructions: ['Roast at 425°F for 12 minutes. Enjoy!'] };
  let fetched = 0;
  const { alex, sam } = await open({ fetchPage: async (url) => { fetched++; return url.includes('plain') ? '<h1>Beans</h1><p>Ingredients</p><p>1 can beans</p><p>1 onion</p><p>Method</p><p>Cook the beans gently.</p>' : `<script type="application/ld+json">${JSON.stringify(recipe)}</script>`; } });
  const url = 'https://example.com/salmon';
  const { id, title } = await alex('POST', '/api/ideas/link', { start: START, url });
  assert.equal(title, 'Salmon Bowl');
  const saved = (await alex('GET', '/api/recipes')).recipes.find((r) => r.id === id);
  assert.deepEqual([saved.steps, saved.ingredients[0], saved.sourceUrl], [['Roast at 425°F for 12 minutes.'], '2 salmon fillets', url]);
  assert.ok(saved.nutrition.protein > 30);
  assert.equal((await sam('POST', '/api/ideas/link', { start: START, url })).known, true);
  assert.equal(fetched, 1);
  const { picks } = await sam('POST', '/api/ideas/shuffle', { start: START });
  assert.equal(picks.filter((p) => p.recipeId === id).length, 1);
  assert.equal(picks[0].recipeId, id);
  assert.equal(picks.length, 10);
  await alex('DELETE', '/api/ideas/link', { start: START, id });
  assert.ok(!(await alex('GET', `/api/ideas?start=${START}`)).picks.some((p) => p.recipeId === id));

  const guess = await alex('POST', '/api/ideas/link', { start: START, url: 'https://example.com/plain' });
  assert.equal(guess.id, undefined);
  const kept = await alex('POST', '/api/recipes', { ...guess.draft, ideaWeek: START });
  assert.equal((await alex('GET', `/api/ideas?start=${START}`)).picks[0].recipeId, kept.id);
});

test('skipping and eating out are marked per person, and a meal nobody has needs no shopping', async () => {
  const { alex, sam, guest } = await open();
  const { id: recipeId } = await alex('POST', '/api/recipes', { title: 'Beans', servings: 2, ingredients: ['1 can white beans'], slots: ['dinner'], nutrition: { kcal: 300 } });
  const { id: planId } = await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId });
  const marks = async () => (await alex('GET', `/api/week?start=${START}`)).eaten.map((e) => [e.user, e.kind, e.title, e.nutrition?.kcal ?? null]);
  const toBuy = async () => (await alex('GET', `/api/shopping?start=${START}`)).items.length;
  await alex('POST', '/api/eaten', { planId });
  await alex('POST', '/api/eaten', { planId, kind: 'skipped' }); // changes the answer, doesn't add one
  assert.deepEqual(await marks(), [['p1', 'skipped', 'Beans', null]]);
  assert.equal(await toBuy(), 1);
  await sam('POST', '/api/eaten', { planId, kind: 'out', title: 'Thai place', nutrition: { kcal: 700 }, both: true });
  assert.deepEqual(await marks(), [['p1', 'skipped', 'Beans', null], ['p2', 'out', 'Thai place', 700]]);
  assert.equal(await toBuy(), 0);
  await alex('POST', '/api/eaten', { planId });
  assert.equal(await toBuy(), 1);
  await sam('POST', '/api/eaten', { date: START, slot: 'lunch', kind: 'out', both: true });
  await sam('POST', '/api/eaten', { date: START, slot: 'lunch', kind: 'skipped' });
  assert.deepEqual((await marks()).slice(-2), [['p1', 'out', 'Ate out', null], ['p2', 'skipped', 'Skipped', null]]);
  assert.equal((await alex('POST', '/api/eaten', { planId, kind: 'nope' })).status, 400);
  assert.deepEqual((await guest('GET', `/api/week?start=${START}`)).eaten, []);
});

test('a planned recipe shows what is at home, bought and still needed', async () => {
  const { alex, sam } = await open();
  await sam('POST', '/api/pantry', { name: 'olive oil' });
  const { id: recipeId } = await alex('POST', '/api/recipes', { title: 'Beans', servings: 2, ingredients: ['1 can white beans', '4 cups kale', '1 tbsp olive oil', '1 cup water'], slots: ['dinner'] });
  await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId });
  const check = async () => (await alex('GET', `/api/week?start=${START}`)).plan[0].ingredients.map((i) => i.status);
  assert.deepEqual(await check(), ['need', 'need', 'have']);
  await alex('PUT', '/api/shopping/state', { start: START, key: 'kale', state: 'checked' });
  assert.deepEqual(await check(), ['need', 'bought', 'have']);
  await alex('POST', '/api/shopping/finish', { start: START });
  assert.deepEqual(await check(), ['need', 'bought', 'have']);
  await alex('PATCH', '/api/pantry', { key: 'kale', low: true });
  assert.deepEqual(await check(), ['need', 'need', 'have']);
  await alex('PUT', '/api/shopping/state', { start: START, key: 'white bean', state: 'skip' });
  assert.deepEqual(await check(), ['have', 'need', 'have']);
});

test('favorites keep the date and how often each person has had them', async () => {
  const { alex, sam, guest } = await open();
  const { id } = (await alex('GET', '/api/recipes')).recipes[0];
  await alex('PUT', `/api/recipes/${id}/rating`, { value: 1 });
  await sam('PUT', `/api/recipes/${id}/rating`, { value: -1 });
  const { id: planId } = await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId: id });
  await alex('POST', '/api/eaten', { planId });
  await sam('POST', '/api/eaten', { planId, kind: 'skipped' });
  await alex('DELETE', `/api/plan/${planId}`);
  const seen = async (as) => (await as('GET', '/api/recipes')).recipes.find((r) => r.id === id);
  assert.deepEqual([(await seen(sam)).liked, (await seen(sam)).had], [{ p1: '2027-01-03' }, { p1: { times: 1, last: START } }]);
  assert.deepEqual((await seen(guest)).had, {});
});

test('older databases are brought up to date without losing meals', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'meals-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE eaten (id INTEGER PRIMARY KEY, user TEXT NOT NULL, date TEXT NOT NULL, slot TEXT NOT NULL, plan_id INTEGER, title TEXT NOT NULL, servings REAL NOT NULL, nutrition TEXT, at TEXT NOT NULL);
    INSERT INTO eaten VALUES (1, 'p1', '2026-12-30', 'dinner', NULL, 'Soup', 1, NULL, 'x')`);
  old.exec("CREATE TABLE recipes (id INTEGER PRIMARY KEY, title TEXT NOT NULL, archived INTEGER)");
  old.close();
  for (let i = 0; i < 2; i++) openDb(path).close();
  const now = new DatabaseSync(path);
  assert.deepEqual({ ...now.prepare('SELECT title, kind, recipe_id FROM eaten').get() }, { title: 'Soup', kind: 'ate', recipe_id: null });
  now.close();
});

test('photos are optional, only for signed-in people, and removed when nothing uses them', async () => {
  const { alex, guest } = await open();
  const data = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64');
  const { photo } = await alex('PUT', '/api/recipes/1/photo', { data });
  await alex('PUT', '/api/recipes/2/photo', { data });
  const seen = async (as) => (await as('GET', '/api/recipes')).recipes.find((r) => r.id === 1).photo;
  assert.deepEqual([await seen(alex), await seen(guest)], [photo, null]);
  assert.equal((await alex('GET', `/api/photo/${photo}`)).data, data);
  await alex('PUT', '/api/recipes/1/photo', { data: null });
  assert.equal((await alex('GET', `/api/photo/${photo}`)).status, 200);
  await alex('PUT', '/api/recipes/2/photo', { data: null });
  assert.equal((await alex('GET', `/api/photo/${photo}`)).status, 404);
  assert.equal((await alex('PUT', '/api/recipes/1/photo', { data: Buffer.from('<svg>').toString('base64') })).status, 400);
});

test('leftovers count as a meal and add nothing to the shopping list', async () => {
  const { alex } = await open();
  const { id: recipeId } = await alex('POST', '/api/recipes', { title: 'Beans', servings: 4, ingredients: ['1 can white beans'], slots: ['dinner'], nutrition: { kcal: 300 } });
  await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId, servings: 4 });
  const { id: planId } = await alex('POST', '/api/plan', { date: '2027-01-05', slot: 'lunch', recipeId, servings: 0 });
  assert.equal((await alex('GET', `/api/shopping?start=${START}`)).items[0].amount, '1 can');
  await alex('POST', '/api/eaten', { planId });
  const week = await alex('GET', `/api/week?start=${START}`);
  assert.equal(week.eaten[0].nutrition.kcal, 300);
  assert.equal(week.plan.find((p) => p.id === planId).ingredients, null);
});

test('a meal can move to another day and slot, and marks stay sensible', async () => {
  const { alex, sam } = await open();
  const { id: planId } = await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId: 1, servings: 3 });
  await alex('POST', '/api/plan', { date: '2027-01-06', slot: 'lunch', recipeId: 2 });
  await alex('POST', '/api/eaten', { planId });
  await sam('POST', '/api/eaten', { planId, kind: 'skipped' });
  assert.equal((await sam('PATCH', `/api/plan/${planId}`, { date: '2027-01-06', slot: 'lunch' })).status, 200);
  const { plan, eaten } = await alex('GET', `/api/week?start=${START}`);
  assert.deepEqual(plan.map((p) => [p.date, p.slot, p.servings]), [['2027-01-06', 'lunch', 3], ['2027-01-06', 'lunch', 4]]);
  assert.deepEqual(eaten.map((e) => [e.user, e.kind, e.date, e.planId]), [['p1', 'ate', '2027-01-06', planId], ['p2', 'skipped', START, null]]);
  assert.equal((await alex('PATCH', `/api/plan/${planId}`, { date: '2027-01-06', slot: 'brunch' })).status, 400);
  assert.equal((await alex('PATCH', '/api/plan/999', { slot: 'lunch' })).status, 404);
});

test('plans on the calendar cover the right people, days and meals, and stay private', async () => {
  const { alex, sam, guest } = await open();
  const { id: recipeId } = await alex('POST', '/api/recipes', { title: 'Beans', servings: 2, ingredients: ['1 can white beans'], slots: ['dinner'] });
  await alex('POST', '/api/plan', { date: '2027-01-05', slot: 'dinner', recipeId });
  const toBuy = async () => (await alex('GET', `/api/shopping?start=${START}`)).items.length;
  const trip = { kind: 'away', title: 'Trip', first: '2027-01-02', last: '2027-01-05', slots: ['lunch', 'dinner'], who: ['p2'] };
  const { id } = await sam('POST', '/api/busy', trip);
  assert.equal(await toBuy(), 1); // the other person still needs dinner
  await alex('PUT', `/api/busy/${id}`, { ...trip, who: ['p1', 'p2'] });
  assert.equal(await toBuy(), 0);
  await alex('PUT', `/api/busy/${id}`, { ...trip, who: ['p1', 'p2'], slots: ['lunch'] });
  assert.equal(await toBuy(), 1);
  assert.equal((await alex('GET', `/api/week?start=${START}`)).busy.length, 1);
  const month = '/api/calendar?from=2027-01-01&to=2027-01-31';
  assert.deepEqual([(await sam('GET', month)).busy[0].title, (await sam('GET', month)).plan.length], ['Trip', 1]);
  assert.deepEqual([(await guest('GET', month)).busy, (await guest('GET', `/api/week?start=${START}`)).busy], [[], []]);
  for (const wrong of [{ last: '2027-01-01' }, { who: [] }, { slots: [] }, { kind: 'x' }]) assert.equal((await alex('POST', '/api/busy', { ...trip, ...wrong })).status, 400);
  await alex('DELETE', `/api/busy/${id}`);
  assert.deepEqual((await sam('GET', month)).busy, []);
});

test('a meal of several dishes can be marked in one go', async () => {
  const { alex } = await open(), planIds = [];
  for (const recipeId of [1, 2]) planIds.push((await alex('POST', '/api/plan', { date: START, slot: 'dinner', recipeId })).id);
  await alex('POST', '/api/eaten/all', { planIds, kind: 'ate' });
  assert.deepEqual((await alex('GET', `/api/week?start=${START}`)).eaten.map((e) => [e.planId, e.kind]), planIds.map((id) => [id, 'ate']));
});

test('nutrition is per person, with goals each person sets for themselves', async () => {
  const { alex, sam } = await open();
  for (const slot of ['breakfast', 'lunch', 'dinner']) await alex('POST', '/api/plan', { date: START, slot, recipeId: 1 });
  await alex('PUT', '/api/goals', { protein: 110, fiber: 30 });
  await alex('POST', '/api/busy', { kind: 'out', first: START, last: START, slots: ['dinner'], who: ['p2'] });
  const { people } = await sam('GET', `/api/nutrition?start=${START}`);
  assert.deepEqual(people.map((p) => [p.goals.protein, p.goals.own, p.counted]), [[110, true, 1], [50, false, 0]]);
  assert.equal((await alex('PUT', '/api/goals', { protein: 5, fiber: 30 })).status, 400);
});

test('whole meals and days can be skipped, fended for or eaten out, with what was eaten', async () => {
  const { alex, sam } = await open();
  const dish = async (slot, title) => { const { id: recipeId } = await alex('POST', '/api/recipes', { title, servings: 2, slots: [slot], ingredients: [`1 can ${title}`], steps: ['Cook.'] }); return (await alex('POST', '/api/plan', { date: START, slot, recipeId })).id; };
  const main = await dish('dinner', 'chickpeas'), side = await dish('dinner', 'corn');
  const week = async () => (await alex('GET', `/api/week?start=${START}`)), rows = async (user) => (await week()).eaten.filter((e) => e.user === user).map((e) => [e.slot, e.kind, e.title, e.food, e.nutrition?.kcal ?? null, e.planId]);
  const away = (who, body) => who('POST', '/api/eaten/away', { date: START, ...body });
  const toBuy = async () => (await alex('GET', `/api/shopping?start=${START}`)).items.length;
  assert.equal(await toBuy(), 2);

  assert.equal((await away(alex, { slots: ['breakfast', 'lunch', 'dinner'], kind: 'own' })).status, 200);
  assert.deepEqual(await rows('p1'), ['breakfast', 'lunch', 'dinner'].map((s) => [s, 'own', 'Fend for myself', null, null, null]));
  assert.equal(await toBuy(), 2, 'one person is still eating');
  await away(alex, { slots: ['dinner'], kind: 'out', title: 'Thai place', food: 'Pad see ew', nutrition: { kcal: 700 }, both: true });
  assert.deepEqual((await rows('p1')).at(-1), ['dinner', 'out', 'Thai place', 'Pad see ew', 700, null]);
  assert.deepEqual(await rows('p2'), [['dinner', 'out', 'Thai place', null, null, null]], 'the other person gets the place, not the food');
  assert.equal(await toBuy(), 0);

  await sam('POST', '/api/eaten', { planId: main }); // home after all, for one dish
  assert.deepEqual((await rows('p2')).map((r) => r[1]), ['ate']);
  await away(alex, { slots: ['dinner'], kind: 'skipped', food: 'ignored', both: true });
  assert.deepEqual((await rows('p1')).at(-1), ['dinner', 'skipped', 'Skipped', null, null, null]);
  assert.deepEqual((await rows('p2')).map((r) => r[1]), ['ate'], 'their own answer stays');

  assert.equal((await away(alex, { slots: [], kind: 'own' })).status, 400);
  assert.equal((await away(alex, { slots: ['lunch'], kind: 'ate' })).status, 400);
  assert.equal((await away(alex, { slots: ['lunch', 'dinner'], kind: 'own', food: 'Soup' })).status, 400);

  // Skipping one dish of several goes when the dish does, and doesn't turn into skipping the meal.
  await sam('POST', '/api/eaten', { planId: side, kind: 'skipped' });
  await alex('PATCH', `/api/plan/${side}`, { slot: 'lunch' });
  assert.deepEqual((await rows('p2')).map((r) => r[1]), ['ate']);
});
