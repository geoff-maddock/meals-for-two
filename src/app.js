// The whole API as one function from Request to Response, with storage and page fetching passed in.
import { checkPassword, makeLimiter, makeSession, readSession, SESSION_DAYS } from './auth.js';
import { AISLES, NUTRIENTS } from './foods.js';
import { combine, estimateNutrition, itemKey, parseIngredient } from './ingredients.js';
import { fromHtml, fromText } from './import.js';
import { hash, suggest } from './ideas.js';
import { STARTERS } from './starters.js';

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
const PLACES = ['fridge', 'freezer', 'pantry'];

class Problem extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new Problem(status, message); };

const text = (v, max, label, required = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  need(s || !required, `${label} is missing.`);
  need(s.length <= max, `${label} is too long.`);
  return s;
};
const number = (v, min, max, label) => { const n = Number(v); need(v !== null && v !== '' && Number.isFinite(n) && n >= min && n <= max, `${label} should be between ${min} and ${max}.`); return n; };
const oneOf = (v, options, label) => { need(options.includes(v), `${label} isn’t one of the choices.`); return v; };
const lines = (v, max, label) => { need(Array.isArray(v) && v.length <= max, `${label} should be a list.`); return v.map((l) => text(l, 2000, label, false)).filter(Boolean); };
export function date(v) {
  need(/^\d{4}-\d\d-\d\d$/.test(v ?? ''), 'That date isn’t valid.');
  const d = new Date(`${v}T00:00:00Z`);
  need(!Number.isNaN(+d) && d.toISOString().startsWith(v), 'That date isn’t valid.');
  return v;
}
const addDays = (v, n) => new Date(Date.parse(`${v}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const monday = (v) => { date(v); return addDays(v, -((new Date(`${v}T00:00:00Z`).getUTCDay() + 6) % 7)); };
const nutritionOf = (v) => (v === null || v === undefined ? null : Object.fromEntries(NUTRIENTS.map((n) => [n, number(v[n] ?? 0, 0, 10000, n)])));
const link = (v) => {
  const s = text(v, 2000, 'The link', false);
  if (!s) return null;
  let url;
  try { url = new URL(s); } catch { need(false, 'That link isn’t valid.'); }
  need(/^https?:$/.test(url.protocol), 'Links should start with http or https.');
  return url.href;
};

export async function createApp({ db, config, fetchPage, limiter = makeLimiter(), now = () => new Date() }) {
  const users = config.users.map(({ id, name }) => ({ id, name }));
  const nameOf = (id) => users.find((u) => u.id === id)?.name ?? null;
  const stamp = () => now().toISOString();
  const note = (user, what) => db.run('INSERT INTO activity (user, text, at) VALUES (?, ?, ?)', user, what, stamp());

  if (!(await db.get('SELECT 1 AS x FROM recipes LIMIT 1'))) {
    for (const s of STARTERS) {
      await db.run(`INSERT INTO recipes (title, servings, minutes, slots, tags, ingredients, steps, nutrition, nutrition_from, starter, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'estimate', 1, ?)`, s.title, s.servings, s.minutes, JSON.stringify(s.slots), JSON.stringify(s.tags),
      JSON.stringify(s.ingredients), JSON.stringify(s.steps), JSON.stringify(estimateNutrition(s.ingredients, s.servings).perServing), stamp());
    }
  }

  const shape = (row, ratings, signedIn) => ({
    id: row.id, title: row.title, sourceUrl: row.source_url, servings: row.servings, minutes: row.minutes,
    slots: JSON.parse(row.slots), tags: JSON.parse(row.tags), ingredients: JSON.parse(row.ingredients),
    // Other people's written instructions stay private to the household. The link is public.
    steps: row.source_url && !signedIn ? [] : JSON.parse(row.steps), stepsHidden: Boolean(row.source_url && !signedIn),
    notes: signedIn ? row.notes : '', nutrition: JSON.parse(row.nutrition ?? 'null'), nutritionFrom: row.nutrition_from,
    starter: Boolean(row.starter), addedBy: nameOf(row.added_by), ratings: ratings[row.id] ?? {},
  });

  async function recipes(signedIn = true) {
    const ratings = {};
    for (const r of await db.all('SELECT * FROM ratings')) (ratings[r.recipe_id] ??= {})[r.user] = r.value;
    return (await db.all('SELECT * FROM recipes WHERE archived = 0 ORDER BY title COLLATE NOCASE')).map((r) => shape(r, ratings, signedIn));
  }
  const recipeRow = async (id) => { const r = await db.get('SELECT * FROM recipes WHERE id = ? AND archived = 0', Number(id)); need(r, 'That recipe is gone.', 404); return r; };

  function recipeFields(b) {
    const ingredients = lines(b.ingredients, 80, 'Ingredients');
    const servings = number(b.servings, 0.5, 50, 'Servings');
    const own = nutritionOf(b.nutrition);
    const slots = (Array.isArray(b.slots) ? b.slots : []).filter((s) => SLOTS.includes(s));
    return {
      title: text(b.title, 200, 'The title'), source_url: link(b.sourceUrl), servings,
      minutes: b.minutes ? Math.round(number(b.minutes, 1, 6000, 'Minutes')) : null,
      slots: JSON.stringify(slots.length ? slots : ['dinner']),
      tags: JSON.stringify([...new Set(lines(b.tags ?? [], 20, 'Tags').map((t) => t.toLowerCase().slice(0, 30)))]),
      ingredients: JSON.stringify(ingredients), steps: JSON.stringify(lines(b.steps ?? [], 80, 'Steps')), notes: text(b.notes, 4000, 'The note', false),
      nutrition: JSON.stringify(own ?? estimateNutrition(ingredients, servings).perServing), nutrition_from: own ? 'entered' : 'estimate',
    };
  }

  async function week(start, user) {
    const end = addDays(start, 6);
    const plan = (await db.all('SELECT * FROM plan WHERE date BETWEEN ? AND ? ORDER BY id', start, end))
      .map((p) => ({ id: p.id, date: p.date, slot: p.slot, recipeId: p.recipe_id, title: p.title, servings: p.servings, addedBy: p.added_by }));
    // What each person ate is only shown to the household.
    const eaten = user ? (await db.all('SELECT * FROM eaten WHERE date BETWEEN ? AND ? ORDER BY id', start, end))
      .map((e) => ({ id: e.id, user: e.user, date: e.date, slot: e.slot, planId: e.plan_id, title: e.title, servings: e.servings, nutrition: JSON.parse(e.nutrition ?? 'null') })) : [];
    return { start, plan, eaten };
  }

  async function shopping(start) {
    const plan = await db.all(`SELECT p.servings, r.servings AS makes, r.title, r.ingredients FROM plan p JOIN recipes r ON r.id = p.recipe_id
      WHERE p.date BETWEEN ? AND ?`, start, addDays(start, 6));
    const items = combine(plan.flatMap((p) => JSON.parse(p.ingredients).map((line) => ({ line, scale: p.servings / p.makes, recipe: p.title }))));
    const pantry = new Map((await db.all('SELECT * FROM pantry')).map((p) => [p.key, p]));
    const states = new Map((await db.all('SELECT * FROM shop_state WHERE week = ?', start)).map((s) => [s.key, s.state]));
    const planned = items.map((i) => {
      const state = states.get(i.key), stocked = pantry.has(i.key) && !pantry.get(i.key).low;
      return { ...i, checked: state === 'checked', have: state !== 'checked' && state !== 'need' && (stocked || state === 'skip') };
    });
    const extras = (await db.all('SELECT * FROM shop_extra ORDER BY id')).map((e) => {
      const parsed = parseIngredient(e.name);
      return { id: e.id, key: itemKey(parsed), name: e.name, amount: '', aisle: parsed.food?.aisle ?? 'other', checked: Boolean(e.checked), have: false, recipes: [], addedBy: nameOf(e.added_by) };
    });
    const low = [...pantry.values()].filter((p) => p.low && !items.some((i) => i.key === p.key))
      .map((p) => ({ key: p.key, name: p.name, amount: '', aisle: parseIngredient(p.name).food?.aisle ?? 'other', checked: states.get(p.key) === 'checked', have: states.get(p.key) === 'skip', recipes: [], low: true }));
    return { start, aisles: AISLES, items: [...planned, ...low, ...extras] };
  }

  async function ideas(start, fresh = false) {
    const all = await recipes();
    let row = await db.get('SELECT * FROM ideas WHERE week = ?', start);
    if (!row || fresh) {
      const round = (row?.round ?? 0) + 1;
      const recent = new Map();
      for (const p of await db.all('SELECT recipe_id, MAX(date) AS last FROM plan WHERE recipe_id IS NOT NULL AND date < ? GROUP BY recipe_id', start)) {
        recent.set(p.recipe_id, (Date.parse(start) - Date.parse(p.last)) / 864e5);
      }
      const picks = suggest({
        recipes: all, users, recent, seed: hash(`${start}#${round}`),
        pantry: (await db.all('SELECT key FROM pantry WHERE low = 0')).map((p) => p.key),
        avoid: (await db.all('SELECT word FROM avoid')).map((a) => a.word),
      });
      row = { picks: JSON.stringify(picks) };
      await db.run('INSERT INTO ideas (week, picks, round, at) VALUES (?, ?, ?, ?) ON CONFLICT (week) DO UPDATE SET picks = excluded.picks, round = excluded.round, at = excluded.at',
        start, row.picks, round, stamp());
    }
    const known = new Set(all.map((r) => r.id));
    return { start, picks: JSON.parse(row.picks).filter((p) => known.has(p.recipeId)), avoid: await db.all('SELECT word FROM avoid ORDER BY word').then((a) => a.map((x) => x.word)) };
  }

  const putPantry = (name, place, amount, user) => {
    const key = itemKey(parseIngredient(name));
    return db.run(`INSERT INTO pantry (key, name, place, amount, low, updated_by, at) VALUES (?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT (key) DO UPDATE SET name = excluded.name, place = excluded.place, amount = excluded.amount, low = 0, updated_by = excluded.updated_by, at = excluded.at`,
    key, name, place, amount, user, stamp());
  };
  const usualPlace = (aisle) => (['produce', 'meat', 'dairy'].includes(aisle) ? 'fridge' : aisle === 'frozen' ? 'freezer' : 'pantry');
  const pantryList = async () => (await db.all('SELECT * FROM pantry ORDER BY name COLLATE NOCASE')).map((p) => ({ key: p.key, name: p.name, place: p.place, amount: p.amount, low: Boolean(p.low), updatedBy: nameOf(p.updated_by) }));

  // Anyone may read. Every route marked `edit` needs a signed-in person.
  const routes = [
    ['GET', '/api/me', ({ user }) => ({ user: users.find((u) => u.id === user) ?? null, users })],
    ['GET', '/api/recipes', async ({ user }) => ({ recipes: await recipes(Boolean(user)) })],
    ['GET', '/api/week', ({ query, user }) => week(monday(query.get('start')), user)],
    ['GET', '/api/shopping', ({ query }) => shopping(monday(query.get('start')))],
    ['GET', '/api/pantry', async () => ({ items: await pantryList() })],
    ['GET', '/api/ideas', ({ query }) => {
      const start = monday(query.get('start'));
      const today = stamp().slice(0, 10);
      need(start >= addDays(today, -400) && start <= addDays(today, 60), 'Ideas only go two months ahead.');
      return ideas(start);
    }],

    ['edit GET', '/api/activity', async () => ({ activity: (await db.all('SELECT * FROM activity ORDER BY id DESC LIMIT 40')).map((a) => ({ user: a.user, text: a.text, at: a.at })) })],
    ['edit POST', '/api/recipes', async ({ body, user }) => {
      const f = recipeFields(body), keys = Object.keys(f);
      const { id } = await db.run(`INSERT INTO recipes (${keys.join(', ')}, added_by, updated_by, updated_at) VALUES (${keys.map(() => '?').join(', ')}, ?, ?, ?)`, ...Object.values(f), user, user, stamp());
      await note(user, `added the recipe ${f.title}`);
      return { id };
    }],
    ['edit PUT', '/api/recipes/:id', async ({ id, body, user }) => {
      await recipeRow(id);
      const f = recipeFields(body);
      await db.run(`UPDATE recipes SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`, ...Object.values(f), user, stamp(), Number(id));
      await note(user, `edited ${f.title}`);
      return { id: Number(id) };
    }],
    ['edit DELETE', '/api/recipes/:id', async ({ id, user }) => {
      const r = await recipeRow(id);
      await db.run('UPDATE recipes SET archived = 1, updated_by = ?, updated_at = ? WHERE id = ?', user, stamp(), r.id);
      await note(user, `removed the recipe ${r.title}`);
    }],
    ['edit PUT', '/api/recipes/:id/rating', async ({ id, body, user }) => {
      const r = await recipeRow(id), value = oneOf(body.value, [1, 0, -1], 'That rating');
      if (value) await db.run('INSERT INTO ratings (recipe_id, user, value, at) VALUES (?, ?, ?, ?) ON CONFLICT (recipe_id, user) DO UPDATE SET value = excluded.value, at = excluded.at', r.id, user, value, stamp());
      else await db.run('DELETE FROM ratings WHERE recipe_id = ? AND user = ?', r.id, user);
      if (value) await note(user, value > 0 ? `likes ${r.title}` : `would rather skip ${r.title}`);
    }],
    ['edit POST', '/api/estimate', ({ body }) => estimateNutrition(lines(body.ingredients, 80, 'Ingredients'), number(body.servings, 0.5, 50, 'Servings'))],
    ['edit POST', '/api/import', async ({ body }) => {
      if (body.text) {
        const draft = fromText(text(body.text, 60_000, 'The recipe'));
        need(draft?.ingredients.length, 'I couldn’t find an ingredient list in that text. Put “Ingredients” on its own line above the list and try again.', 422);
        return { draft };
      }
      const url = link(body.url);
      need(url, 'Add a link or paste the recipe.');
      let html;
      try { html = await fetchPage(url); } catch (e) { need(false, `Couldn’t open that page (${e.message.replace(/\.$/, '')}). Some sites, such as NYT Cooking, block this. Copy the recipe and paste it instead.`, 422); }
      const draft = fromHtml(html, url);
      need(draft, 'That page doesn’t include a recipe I can read. Copy the recipe and paste it instead.', 422);
      return { draft };
    }],

    ['edit POST', '/api/plan', async ({ body, user }) => {
      const r = body.recipeId ? await recipeRow(body.recipeId) : null;
      const title = r?.title ?? text(body.title, 200, 'The meal');
      const day = date(body.date), slot = oneOf(body.slot, SLOTS, 'That meal');
      const { id } = await db.run('INSERT INTO plan (date, slot, recipe_id, title, servings, added_by, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        day, slot, r?.id ?? null, title, number(body.servings ?? r?.servings ?? 2, 0.5, 50, 'Servings'), user, stamp());
      await note(user, `planned ${title} for ${slot} on ${day}`);
      return { id };
    }],
    ['edit PATCH', '/api/plan/:id', async ({ id, body }) => {
      const { changes } = await db.run('UPDATE plan SET servings = ? WHERE id = ?', number(body.servings, 0.5, 50, 'Servings'), Number(id));
      need(changes, 'That meal is no longer on the plan.', 404);
    }],
    ['edit DELETE', '/api/plan/:id', async ({ id, user }) => {
      const p = await db.get('SELECT * FROM plan WHERE id = ?', Number(id));
      if (!p) return;
      await db.run('DELETE FROM plan WHERE id = ?', p.id);
      await note(user, `took ${p.title} off ${p.date}`);
    }],
    ['edit POST', '/api/eaten', async ({ body, user }) => {
      const p = body.planId ? await db.get('SELECT * FROM plan WHERE id = ?', Number(body.planId)) : null;
      need(p || !body.planId, 'That meal is no longer on the plan.', 404);
      if (p && await db.get('SELECT 1 AS x FROM eaten WHERE plan_id = ? AND user = ?', p.id, user)) return;
      const r = p?.recipe_id ? await db.get('SELECT nutrition FROM recipes WHERE id = ?', p.recipe_id) : null;
      const servings = number(body.servings ?? 1, 0.25, 20, 'Servings');
      const per = r ? JSON.parse(r.nutrition ?? 'null') : nutritionOf(body.nutrition);
      const total = per && Object.fromEntries(NUTRIENTS.map((n) => [n, Math.round(per[n] * servings)]));
      const title = p?.title ?? text(body.title, 200, 'The meal');
      const { id } = await db.run('INSERT INTO eaten (user, date, slot, plan_id, title, servings, nutrition, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        user, p?.date ?? date(body.date), p?.slot ?? oneOf(body.slot, SLOTS, 'That meal'), p?.id ?? null, title, servings, total && JSON.stringify(total), stamp());
      return { id };
    }],
    ['edit DELETE', '/api/eaten/:id', async ({ id, user }) => {
      const { changes } = await db.run('DELETE FROM eaten WHERE id = ? AND user = ?', Number(id), user);
      need(changes, 'You can only change your own meals.', 403);
    }],

    ['edit POST', '/api/ideas/shuffle', ({ body }) => ideas(monday(body.start), true)],
    ['edit PUT', '/api/avoid', async ({ body, user }) => {
      const words = [...new Set(lines(body.words, 40, 'The list').map((w) => w.toLowerCase().slice(0, 40)))];
      await db.run('DELETE FROM avoid');
      for (const w of words) await db.run('INSERT INTO avoid (word, added_by) VALUES (?, ?)', w, user);
      await note(user, words.length ? `set the won’t-eat list to ${words.join(', ')}` : 'cleared the won’t-eat list');
    }],

    ['edit POST', '/api/shopping', async ({ body, user }) => {
      const name = text(body.name, 120, 'The item');
      await db.run('INSERT INTO shop_extra (name, added_by, at) VALUES (?, ?, ?)', name, user, stamp());
      await note(user, `added ${name} to the shopping list`);
    }],
    ['edit PATCH', '/api/shopping/:id', async ({ id, body }) => { await db.run('UPDATE shop_extra SET checked = ? WHERE id = ?', body.checked ? 1 : 0, Number(id)); }],
    ['edit DELETE', '/api/shopping/:id', async ({ id }) => { await db.run('DELETE FROM shop_extra WHERE id = ?', Number(id)); }],
    ['edit PUT', '/api/shopping/state', async ({ body, user }) => {
      const start = monday(body.start), key = text(body.key, 200, 'The item'), state = oneOf(body.state, ['checked', 'need', 'skip', 'auto'], 'That state');
      if (state === 'auto') await db.run('DELETE FROM shop_state WHERE week = ? AND key = ?', start, key);
      else await db.run('INSERT INTO shop_state (week, key, state, by) VALUES (?, ?, ?, ?) ON CONFLICT (week, key) DO UPDATE SET state = excluded.state, by = excluded.by', start, key, state, user);
    }],
    ['edit POST', '/api/shopping/finish', async ({ body, user }) => {
      const start = monday(body.start);
      const bought = (await shopping(start)).items.filter((i) => i.checked);
      for (const i of bought) {
        const known = await db.get('SELECT place, amount FROM pantry WHERE key = ?', i.key);
        await putPantry(i.id ? parseIngredient(i.name).food?.name ?? i.name : i.name, known?.place ?? usualPlace(i.aisle), i.amount, user);
        if (i.id) await db.run('DELETE FROM shop_extra WHERE id = ?', i.id);
        await db.run('DELETE FROM shop_state WHERE week = ? AND key = ?', start, i.key);
      }
      if (bought.length) await note(user, `did the shopping (${bought.length} item${bought.length > 1 ? 's' : ''})`);
      return { moved: bought.length };
    }],

    ['edit POST', '/api/pantry', async ({ body, user }) => {
      const name = text(body.name, 120, 'The item');
      const place = PLACES.includes(body.place) ? body.place : usualPlace(parseIngredient(name).food?.aisle);
      await putPantry(name, place, text(body.amount, 60, 'The amount', false), user);
    }],
    ['edit PATCH', '/api/pantry', async ({ body, user }) => {
      const p = await db.get('SELECT * FROM pantry WHERE key = ?', text(body.key, 200, 'The item'));
      need(p, 'That’s no longer in the pantry.', 404);
      await db.run('UPDATE pantry SET low = ?, place = ?, amount = ?, updated_by = ?, at = ? WHERE key = ?',
        body.low === undefined ? p.low : body.low ? 1 : 0, body.place ? oneOf(body.place, PLACES, 'That place') : p.place,
        body.amount === undefined ? p.amount : text(body.amount, 60, 'The amount', false), user, stamp(), p.key);
    }],
    ['edit DELETE', '/api/pantry', async ({ body }) => { await db.run('DELETE FROM pantry WHERE key = ?', text(body.key, 200, 'The item')); }],
  ].map(([how, path, run]) => {
    const edit = how.startsWith('edit ');
    return { edit, method: how.replace('edit ', ''), pattern: new RegExp(`^${path.replace(':id', '(\\d{1,12})')}$`), run };
  });

  const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data ?? { ok: true }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
  const cookie = (value, age, secure) => `meals=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;

  return async function handle(request, { ip = 'unknown', secure = false } = {}) {
    try {
      const url = new URL(request.url);
      const token = /(?:^|;\s*)meals=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
      const session = readSession(token, config.secret);
      const user = users.some((u) => u.id === session) ? session : null;

      let body = {};
      if (request.method !== 'GET') {
        // Requiring JSON means another website can't make a signed-in browser send an edit.
        need(/^application\/json\b/.test(request.headers.get('content-type') ?? ''), 'Send JSON.', 415);
        const raw = await request.text();
        need(raw.length < 200_000, 'That’s too much text.', 413);
        try { body = JSON.parse(raw || '{}'); } catch { need(false, 'That isn’t valid JSON.'); }
        need(body && typeof body === 'object' && !Array.isArray(body), 'That isn’t valid JSON.');
      }

      if (request.method === 'POST' && url.pathname === '/api/login') {
        need(!limiter.blocked(ip), 'Too many tries. Wait 15 minutes and try again.', 429);
        const password = text(body.password, 200, 'The password');
        const match = config.users.find((u) => checkPassword(password, u.password));
        if (!match) { limiter.fail(ip); need(false, 'That password didn’t match.', 401); }
        limiter.clear(ip);
        return json({ user: { id: match.id, name: match.name } }, 200, { 'set-cookie': cookie(makeSession(match.id, config.secret), SESSION_DAYS * 86400, secure) });
      }
      if (request.method === 'POST' && url.pathname === '/api/logout') return json(null, 200, { 'set-cookie': cookie('', 0, secure) });

      const here = routes.filter((r) => r.pattern.test(url.pathname));
      need(here.length, 'Nothing here.', 404);
      const route = here.find((r) => r.method === request.method);
      need(route, 'That isn’t supported here.', 405);
      need(!route.edit || user, 'Sign in to make changes.', 401);
      return json(await route.run({ id: route.pattern.exec(url.pathname)[1], query: url.searchParams, body, user }));
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong. Try again.' }, 500);
    }
  };
}
