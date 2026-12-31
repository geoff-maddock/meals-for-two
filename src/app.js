// The whole API as one function from Request to Response, with storage and page fetching passed in.
import { AISLES, NUTRIENTS } from './foods.js';
import { ENOUGH, GOALS, tipsFor, weekFor } from './nutrition.js';
import { combine, estimateNutrition, itemKey, parseIngredient } from './ingredients.js';
import { fromHtml, fromText } from './import.js';
import { simplify } from './simplify.js';
import { hash, hasAvoided, suggest } from './ideas.js';
import { STARTERS } from './starters.js';

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
const KINDS = ['ate', 'skipped', 'out'], AWAY = { skipped: 'Skipped', own: 'Fend for myself', out: 'Ate out' };
const PLANS = ['out', 'away', 'other'];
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

/**
 * On a server, `auth` and `limiter` check passwords and cookies. In the browser version neither is given,
 * and the caller says who is signed in.
 */
export async function createApp({ db, config, auth, limiter, photos, fetchPage, readRecipe = async (url) => fromHtml(await fetchPage(url), url), now = () => new Date() }) {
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

  const shape = (row, ratings, signedIn, liked, had) => ({
    id: row.id, title: row.title, sourceUrl: row.source_url, servings: row.servings, minutes: row.minutes,
    slots: JSON.parse(row.slots), tags: JSON.parse(row.tags), ingredients: JSON.parse(row.ingredients),
    // Other people's written instructions stay private to the household. The link is public.
    steps: row.source_url && !signedIn ? [] : JSON.parse(row.steps), stepsHidden: Boolean(row.source_url && !signedIn),
    notes: signedIn ? row.notes : '', photo: signedIn ? row.photo ?? null : null, nutrition: JSON.parse(row.nutrition ?? 'null'), nutritionFrom: row.nutrition_from,
    starter: Boolean(row.starter), addedBy: nameOf(row.added_by), ratings: ratings[row.id] ?? {},
    liked: liked[row.id] ?? {}, had: had[row.id] ?? {},
  });

  async function recipes(signedIn = true) {
    const ratings = {}, liked = {}, had = {};
    for (const r of await db.all('SELECT * FROM ratings')) {
      (ratings[r.recipe_id] ??= {})[r.user] = r.value;
      if (r.value > 0) (liked[r.recipe_id] ??= {})[r.user] = r.at.slice(0, 10);
    }
    if (signedIn) for (const e of await db.all("SELECT recipe_id, user, COUNT(*) AS times, MAX(date) AS last FROM eaten WHERE kind = 'ate' AND recipe_id IS NOT NULL GROUP BY recipe_id, user")) (had[e.recipe_id] ??= {})[e.user] = { times: e.times, last: e.last };
    return (await db.all('SELECT * FROM recipes WHERE archived = 0 ORDER BY title COLLATE NOCASE')).map((r) => shape(r, ratings, signedIn, liked, had));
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

  // Zero servings means leftovers: it counts as a meal, and there's nothing to buy.
  // A meal everyone skipped, swapped for eating out or has other plans for needs no shopping, and doesn't count as having had it.
  async function stillOn(meals) {
    if (!meals.length) return meals;
    const missing = new Map();
    for (const e of await db.all("SELECT plan_id, user FROM eaten WHERE kind <> 'ate' AND plan_id IS NOT NULL")) missing.set(e.plan_id, [...missing.get(e.plan_id) ?? [], e.user]);
    const dates = meals.map((m) => m.date).sort(), plans = await busy(dates[0], dates.at(-1));
    // Someone who is missing the whole meal misses each dish, unless they marked that dish as eaten.
    const whole = await db.all("SELECT date, slot, user FROM eaten WHERE kind <> 'ate' AND plan_id IS NULL AND date BETWEEN ? AND ?", dates[0], dates.at(-1));
    const ate = new Set((await db.all("SELECT plan_id, user FROM eaten WHERE kind = 'ate' AND plan_id IS NOT NULL")).map((e) => `${e.plan_id} ${e.user}`));
    return meals.filter((m) => {
      const out = new Set([...missing.get(m.id) ?? [], ...whole.filter((e) => e.date === m.date && e.slot === m.slot && !ate.has(`${m.id} ${e.user}`)).map((e) => e.user), ...plans.filter((b) => b.first <= m.date && b.last >= m.date && b.slots.includes(m.slot)).flatMap((b) => b.who)]);
      return users.some((u) => !out.has(u.id));
    });
  }
  const busy = async (from, to) => (await db.all('SELECT * FROM busy WHERE first <= ? AND last >= ? ORDER BY first, id', to, from))
    .map((b) => ({ id: b.id, first: b.first, last: b.last, slots: JSON.parse(b.slots), who: JSON.parse(b.who), kind: b.kind, title: b.title }));
  function busyFields(b) {
    const first = date(b.first), last = date(b.last || b.first), slots = SLOTS.filter((s) => b.slots?.includes?.(s)), who = users.map((u) => u.id).filter((u) => b.who?.includes?.(u));
    need(last >= first, 'The last day is before the first.');
    need(last <= addDays(first, 366), 'That’s longer than a year.');
    need(slots.length, 'Pick at least one meal.');
    need(who.length, 'Pick who it’s for.');
    const kind = oneOf(b.kind, PLANS, 'That');
    return [first, last, JSON.stringify(slots), JSON.stringify(who), kind, text(b.title, 200, 'The name', false) || { out: 'Eating out', away: 'Away', other: 'Other plans' }[kind]];
  }
  const planned = async (from, to) => (await db.all('SELECT * FROM plan WHERE date BETWEEN ? AND ? ORDER BY id', from, to))
    .map((p) => ({ id: p.id, date: p.date, slot: p.slot, recipeId: p.recipe_id, title: p.title, servings: p.servings, addedBy: p.added_by }));

  /** For each planned recipe, whether each ingredient is at home, bought or still needed. */
  async function ingredientChecks(start) {
    const status = new Map((await shopping(start)).items.filter((i) => !i.id).map((i) => [i.key, i.status]));
    const checks = new Map();
    for (const p of await stillOn(await db.all('SELECT p.id, p.date, p.slot, r.ingredients FROM plan p JOIN recipes r ON r.id = p.recipe_id WHERE p.date BETWEEN ? AND ? AND p.servings > 0', start, addDays(start, 6)))) {
      checks.set(p.id, JSON.parse(p.ingredients).map((line) => ({ line, key: itemKey(parseIngredient(line)) })).filter((i) => status.has(i.key)).map((i) => ({ ...i, status: status.get(i.key) })));
    }
    return checks;
  }

  async function week(start, user) {
    const end = addDays(start, 6);
    const checks = await ingredientChecks(start);
    const plan = (await planned(start, end)).map((p) => ({ ...p, ingredients: checks.get(p.id) ?? null }));
    // What each person ate is only shown to the household.
    const eaten = user ? (await db.all('SELECT * FROM eaten WHERE date BETWEEN ? AND ? ORDER BY id', start, end))
      .map((e) => ({ id: e.id, user: e.user, date: e.date, slot: e.slot, planId: e.plan_id, title: e.title, servings: e.servings, kind: e.kind, food: e.food, nutrition: JSON.parse(e.nutrition ?? 'null') })) : [];
    return { start, plan, eaten, busy: user ? await busy(start, end) : [] };
  }

  async function goalsFor(id) {
    const own = await db.get('SELECT protein, fiber FROM goals WHERE user = ?', id);
    return { ...GOALS, ...own, own: Boolean(own) };
  }
  async function nutrition(start) {
    const end = addDays(start, 6), dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const plan = await planned(start, end), plans = await busy(start, end), rows = await db.all('SELECT * FROM eaten WHERE date BETWEEN ? AND ? ORDER BY id', start, end);
    // Archived recipes still count where they were planned or eaten, but aren't suggested.
    const all = new Map((await db.all('SELECT * FROM recipes')).map((r) => [r.id, { ingredients: JSON.parse(r.ingredients), servings: r.servings, nutrition: JSON.parse(r.nutrition ?? 'null') }]));
    const library = await recipes(true), avoid = (await db.all('SELECT word FROM avoid')).map((a) => a.word);
    const status = new Map();
    for (const i of (await shopping(start)).items) if (i.id && !i.checked) status.set(i.key, 'list');
    for (const p of await db.all('SELECT key FROM pantry WHERE low = 0')) status.set(p.key, 'home');
    const people = [];
    for (const u of users) {
      const eaten = rows.filter((e) => e.user === u.id).map((e) => ({ date: e.date, slot: e.slot, planId: e.plan_id, recipeId: e.recipe_id, servings: e.servings, kind: e.kind, nutrition: JSON.parse(e.nutrition ?? 'null') }));
      const goals = await goalsFor(u.id), week = weekFor({ dates, plan, eaten, busy: plans.filter((b) => b.who.includes(u.id)), recipes: all });
      people.push({ user: u.id, goals, ...week, tips: tipsFor({ week, goals, recipes: library, planned: new Set(plan.map((p) => p.recipeId)), avoid, status, dislikes: (r) => Object.values(r.ratings).includes(-1) }) });
    }
    return { start, enough: ENOUGH, people };
  }
  async function shopping(start) {
    const plan = await stillOn(await db.all(`SELECT p.id, p.date, p.slot, p.servings, r.servings AS makes, r.title, r.ingredients FROM plan p JOIN recipes r ON r.id = p.recipe_id
      WHERE p.date BETWEEN ? AND ? AND p.servings > 0`, start, addDays(start, 6)));
    const items = combine(plan.flatMap((p) => JSON.parse(p.ingredients).map((line) => ({ line, scale: p.servings / p.makes, recipe: p.title }))));
    const pantry = new Map((await db.all('SELECT * FROM pantry')).map((p) => [p.key, p]));
    const states = new Map((await db.all('SELECT * FROM shop_state WHERE week = ?', start)).map((s) => [s.key, s.state]));
    const planned = items.map((i) => {
      const state = states.get(i.key), stocked = pantry.has(i.key) && !pantry.get(i.key).low;
      const checked = state === 'checked', have = !checked && state !== 'need' && (stocked || state === 'skip');
      return { ...i, checked, have, status: checked || (have && state === 'bought') ? 'bought' : have ? 'have' : 'need' };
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
      for (const p of await stillOn(await db.all('SELECT id, date, slot, recipe_id FROM plan WHERE recipe_id IS NOT NULL AND date BETWEEN ? AND ? ORDER BY date', addDays(start, -60), addDays(start, -1)))) {
        recent.set(p.recipe_id, (Date.parse(start) - Date.parse(p.date)) / 864e5);
      }
      // Meals someone added from a link stay on the list when the rest is shuffled.
      const added = JSON.parse(row?.picks ?? '[]').filter((p) => p.addedBy);
      const picks = suggest({
        recipes: all.filter((r) => !added.some((p) => p.recipeId === r.id)), users, recent, seed: hash(`${start}#${round}`),
        pantry: (await db.all('SELECT key FROM pantry WHERE low = 0')).map((p) => p.key),
        avoid: (await db.all('SELECT word FROM avoid')).map((a) => a.word),
      });
      row = { picks: JSON.stringify([...added, ...picks]) };
      await db.run('INSERT INTO ideas (week, picks, round, at) VALUES (?, ?, ?, ?) ON CONFLICT (week) DO UPDATE SET picks = excluded.picks, round = excluded.round, at = excluded.at',
        start, row.picks, round, stamp());
    }
    const known = new Set(all.map((r) => r.id));
    return { start, picks: JSON.parse(row.picks).filter((p) => known.has(p.recipeId)), avoid: await db.all('SELECT word FROM avoid ORDER BY word').then((a) => a.map((x) => x.word)) };
  }

  async function readLink(url) {
    let draft;
    try { draft = await readRecipe(url); } catch (e) { need(false, `Couldn’t open that page (${e.message.replace(/\.$/, '')}). Some sites, such as NYT Cooking, block this. Copy the recipe and paste it instead.`, 422); }
    need(draft, 'That page doesn’t include a recipe I can read. Copy the recipe and paste it instead.', 422);
    return simplify(draft);
  }

  async function saveRecipe(body, user) {
    const f = recipeFields(body), keys = Object.keys(f);
    const { id } = await db.run(`INSERT INTO recipes (${keys.join(', ')}, added_by, updated_by, updated_at) VALUES (${keys.map(() => '?').join(', ')}, ?, ?, ?)`, ...Object.values(f), user, user, stamp());
    await note(user, `added the recipe ${f.title}`);
    return id;
  }

  /** Puts a recipe at the top of a week's ideas. */
  async function addIdea(start, id, user) {
    const { picks, avoid } = await ideas(start);
    const r = (await recipes()).find((x) => x.id === id);
    const reasons = [`${nameOf(user)} added it`];
    if (hasAvoided(r, avoid)) reasons.push('It has something on your won’t-eat list');
    const slot = r.slots.find((s) => s === 'dinner') ?? r.slots[0];
    await db.run('UPDATE ideas SET picks = ? WHERE week = ?', JSON.stringify([{ slot, recipeId: id, reasons, addedBy: user }, ...picks.filter((p) => p.recipeId !== id)]), start);
  }

  const putPantry = (name, place, amount, user) => {
    const key = itemKey(parseIngredient(name));
    return db.run(`INSERT INTO pantry (key, name, place, amount, low, updated_by, at) VALUES (?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT (key) DO UPDATE SET name = excluded.name, place = excluded.place, amount = excluded.amount, low = 0, updated_by = excluded.updated_by, at = excluded.at`,
    key, name, place, amount, user, stamp());
  };
  const usualPlace = (aisle) => (['produce', 'meat', 'dairy'].includes(aisle) ? 'fridge' : aisle === 'frozen' ? 'freezer' : 'pantry');
  const pantryList = async () => (await db.all('SELECT * FROM pantry ORDER BY name COLLATE NOCASE')).map((p) => ({ key: p.key, name: p.name, place: p.place, amount: p.amount, low: Boolean(p.low), updatedBy: nameOf(p.updated_by) }));

  const ideaWeek = (v) => {
    const start = monday(v), today = stamp().slice(0, 10);
    need(start >= addDays(today, -400) && start <= addDays(today, 60), 'Ideas only go two months ahead.');
    return start;
  };

  /** Records what one person did about a meal: ate it, skipped it or ate out. */
  async function recordMeal(body, user) {
    const p = body.planId ? await db.get('SELECT * FROM plan WHERE id = ?', Number(body.planId)) : null;
    need(p || !body.planId, 'That meal is no longer on the plan.', 404);
    const kind = oneOf(body.kind ?? 'ate', KINDS, 'That'), day = p?.date ?? date(body.date), slot = p?.slot ?? oneOf(body.slot, SLOTS, 'That meal');
    if (kind !== 'ate') {
      const own = kind === 'out' ? nutritionOf(body.nutrition) : null;
      const title = kind === 'out' ? text(body.title, 200, 'The place', false) || 'Ate out' : p?.title ?? 'Skipped';
      const mark = async (who, nutrition) => {
        await db.run(p ? 'DELETE FROM eaten WHERE user = ? AND plan_id = ?' : "DELETE FROM eaten WHERE user = ? AND plan_id IS NULL AND kind <> 'ate' AND date = ? AND slot = ?", who, ...(p ? [p.id] : [day, slot]));
        await db.run('INSERT INTO eaten (user, date, slot, plan_id, title, servings, nutrition, at, kind, recipe_id) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)',
          who, day, slot, p?.id ?? null, title, nutrition && JSON.stringify(nutrition), stamp(), kind, p?.recipe_id ?? null);
      };
      await mark(user, own);
      // "Both of us" fills in the other person only where they haven't said anything themselves.
      if (body.both) for (const u of users.filter((x) => x.id !== user)) {
        const said = await (p ? db.get('SELECT 1 AS x FROM eaten WHERE user = ? AND plan_id = ?', u.id, p.id) : db.get('SELECT 1 AS x FROM eaten WHERE user = ? AND date = ? AND slot = ?', u.id, day, slot));
        if (!said) await mark(u.id, null);
      }
      await note(user, `marked ${slot} on ${day} as ${kind === 'out' ? 'eating out' : 'skipped'}${body.both ? ' for both of you' : ''}`);
      return;
    }
    if (p && await db.get("SELECT 1 AS x FROM eaten WHERE plan_id = ? AND user = ? AND kind = 'ate'", p.id, user)) return;
    const r = p?.recipe_id ? await db.get('SELECT nutrition FROM recipes WHERE id = ?', p.recipe_id) : null;
    const servings = number(body.servings ?? 1, 0.25, 20, 'Servings');
    const per = r ? JSON.parse(r.nutrition ?? 'null') : nutritionOf(body.nutrition);
    const total = per && Object.fromEntries(NUTRIENTS.map((n) => [n, Math.round(per[n] * servings)]));
    const title = p?.title ?? text(body.title, 200, 'The meal');
    if (p) { // changing from skipped or out
      await db.run('DELETE FROM eaten WHERE plan_id = ? AND user = ?', p.id, user);
      await db.run("DELETE FROM eaten WHERE plan_id IS NULL AND kind <> 'ate' AND user = ? AND date = ? AND slot = ?", user, day, slot);
    }
    const { id } = await db.run('INSERT INTO eaten (user, date, slot, plan_id, title, servings, nutrition, at, recipe_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      user, day, slot, p?.id ?? null, title, servings, total && JSON.stringify(total), stamp(), p?.recipe_id ?? null);
    return { id };
  }

  /** Marks whole meals on one day as skipped, fending for yourself or eating out. Dishes already marked as eaten stay. */
  async function markAway(body, user) {
    const day = date(body.date), kind = oneOf(body.kind, Object.keys(AWAY), 'That'), slots = SLOTS.filter((s) => body.slots?.includes?.(s));
    need(slots.length, 'Pick at least one meal.');
    const skipped = kind === 'skipped', nutrition = skipped ? null : nutritionOf(body.nutrition), food = skipped ? '' : text(body.food, 300, 'What you ate', false);
    need(slots.length === 1 || (!food && !nutrition), 'Add what you ate one meal at a time.');
    const title = kind === 'out' && text(body.title, 200, 'The place', false) || AWAY[kind];
    for (const slot of slots) {
      await db.run("DELETE FROM eaten WHERE user = ? AND date = ? AND slot = ? AND kind <> 'ate'", user, day, slot);
      const mark = (who, own) => db.run('INSERT INTO eaten (user, date, slot, title, servings, nutrition, at, kind, food) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)',
        who, day, slot, title, own && nutrition ? JSON.stringify(nutrition) : null, stamp(), kind, (own && food) || null);
      await mark(user, true);
      // The other person is filled in only where they haven't said anything themselves.
      if (body.both) for (const u of users.filter((x) => x.id !== user)) if (!await db.get('SELECT 1 AS x FROM eaten WHERE user = ? AND date = ? AND slot = ?', u.id, day, slot)) await mark(u.id, false);
    }
    await note(user, `marked ${slots.join(', ')} on ${day} as ${{ skipped: 'skipped', own: 'fending for themselves', out: 'eating out' }[kind]}${body.both ? ' for both of you' : ''}`);
  }

  /** When a dish leaves its slot, skipping or eating out was about the old time, so it stays there. Skipping one dish of several goes with the dish. */
  async function leaveMarks(p) {
    if (await db.get('SELECT 1 AS x FROM plan WHERE id <> ? AND date = ? AND slot = ?', p.id, p.date, p.slot)) await db.run("DELETE FROM eaten WHERE plan_id = ? AND kind = 'skipped'", p.id);
    await db.run("UPDATE eaten SET plan_id = NULL, recipe_id = NULL WHERE plan_id = ? AND kind <> 'ate'", p.id);
  }

  // Anyone may read. Every route marked `edit` needs a signed-in person.
  const routes = [
    ['GET', '/api/me', ({ user }) => ({ user: users.find((u) => u.id === user) ?? null, users })],
    ['GET', '/api/recipes', async ({ user }) => ({ recipes: await recipes(Boolean(user)) })],
    ['GET', '/api/week', ({ query, user }) => week(monday(query.get('start')), user)],
    // Who is out or away is only shown to the household.
    ['GET', '/api/calendar', async ({ query, user }) => {
      const from = date(query.get('from')), to = date(query.get('to'));
      need(to >= from && to <= addDays(from, 100), 'That’s too many days at once.');
      return { plan: await planned(from, to), busy: user ? await busy(from, addDays(to, 365)) : [] };
    }],
    ['GET', '/api/shopping', ({ query }) => shopping(monday(query.get('start')))],
    ['GET', '/api/pantry', async () => ({ items: await pantryList() })],
    ['GET', '/api/ideas', ({ query }) => {
      return ideas(ideaWeek(query.get('start')));
    }],

    ['edit GET', '/api/nutrition', ({ query }) => nutrition(monday(query.get('start')))],
    ['edit PUT', '/api/goals', async ({ body, user }) => {
      await db.run('INSERT INTO goals (user, protein, fiber) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET protein = excluded.protein, fiber = excluded.fiber',
        user, number(body.protein, 10, 400, 'Protein'), number(body.fiber, 5, 100, 'Fiber'));
    }],
    ['edit GET', '/api/activity', async () => ({ activity: (await db.all('SELECT * FROM activity ORDER BY id DESC LIMIT 40')).map((a) => ({ user: a.user, text: a.text, at: a.at })) })],
    ['edit POST', '/api/recipes', async ({ body, user }) => {
      const start = body.ideaWeek ? ideaWeek(body.ideaWeek) : null;
      const id = await saveRecipe(body, user);
      if (start) await addIdea(start, id, user);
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
    // Photos are kept apart from the rest of the data, named after their content.
    ['edit GET', '/api/photo/:name', async ({ id }) => {
      const data = await photos.get(id);
      need(data, 'That photo is gone.', 404);
      return { data };
    }],
    ['edit PUT', '/api/recipes/:id/photo', async ({ id, body, user }) => {
      const r = await recipeRow(id);
      let name = null;
      if (body.data !== null) {
        need(typeof body.data === 'string' && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(body.data), 'That isn’t a JPEG photo.');
        name = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.data)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
        await photos.put(name, body.data);
      }
      await db.run('UPDATE recipes SET photo = ?, updated_by = ?, updated_at = ? WHERE id = ?', name, user, stamp(), r.id);
      if (r.photo && r.photo !== name && !(await db.get('SELECT 1 AS x FROM recipes WHERE photo = ?', r.photo))) await photos.remove(r.photo);
      await note(user, `${name ? 'added a photo to' : 'removed the photo from'} ${r.title}`);
      return { photo: name };
    }],
    ['edit POST', '/api/estimate', ({ body }) => estimateNutrition(lines(body.ingredients, 80, 'Ingredients'), number(body.servings, 0.5, 50, 'Servings'))],
    ['edit POST', '/api/import', async ({ body }) => {
      if (body.text) {
        const draft = fromText(text(body.text, 60_000, 'The recipe'));
        need(draft?.ingredients.length, 'I couldn’t find an ingredient list in that text. Put “Ingredients” on its own line above the list and try again.', 422);
        return { draft: simplify(draft) };
      }
      const url = link(body.url);
      need(url, 'Add a link or paste the recipe.');
      return { draft: await readLink(url) };
    }],

    ['edit POST', '/api/plan', async ({ body, user }) => {
      const r = body.recipeId ? await recipeRow(body.recipeId) : null;
      const title = r?.title ?? text(body.title, 200, 'The meal');
      const day = date(body.date), slot = oneOf(body.slot, SLOTS, 'That meal');
      const { id } = await db.run('INSERT INTO plan (date, slot, recipe_id, title, servings, added_by, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        day, slot, r?.id ?? null, title, number(body.servings ?? r?.servings ?? 2, 0, 50, 'Servings'), user, stamp());
      await note(user, `planned ${title} for ${slot} on ${day}`);
      return { id };
    }],
    ['edit PATCH', '/api/plan/:id', async ({ id, body, user }) => {
      const p = await db.get('SELECT * FROM plan WHERE id = ?', Number(id));
      need(p, 'That meal is no longer on the plan.', 404);
      const day = body.date === undefined ? p.date : date(body.date), slot = body.slot === undefined ? p.slot : oneOf(body.slot, SLOTS, 'That meal');
      await db.run('UPDATE plan SET servings = ?, date = ?, slot = ? WHERE id = ?', body.servings === undefined ? p.servings : number(body.servings, 0, 50, 'Servings'), day, slot, p.id);
      if (day === p.date && slot === p.slot) return;
      // "Ate" goes with the meal.
      await db.run("UPDATE eaten SET date = ?, slot = ? WHERE plan_id = ? AND kind = 'ate'", day, slot, p.id);
      await leaveMarks(p);
      await note(user, `moved ${p.title} to ${slot} on ${day}`);
    }],
    ['edit DELETE', '/api/plan/:id', async ({ id, user }) => {
      const p = await db.get('SELECT * FROM plan WHERE id = ?', Number(id));
      if (!p) return;
      await leaveMarks(p);
      await db.run('DELETE FROM plan WHERE id = ?', p.id);
      await note(user, `took ${p.title} off ${p.date}`);
    }],
    ['edit POST', '/api/busy', async ({ body, user }) => {
      const f = busyFields(body);
      const { id } = await db.run('INSERT INTO busy (first, last, slots, who, kind, title, added_by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...f, user, stamp());
      await note(user, `added ${f[5]} on ${f[0]}`);
      return { id };
    }],
    ['edit PUT', '/api/busy/:id', async ({ id, body }) => {
      const { changes } = await db.run('UPDATE busy SET first = ?, last = ?, slots = ?, who = ?, kind = ?, title = ? WHERE id = ?', ...busyFields(body), Number(id));
      need(changes, 'That’s no longer on the calendar.', 404);
    }],
    ['edit DELETE', '/api/busy/:id', async ({ id, user }) => {
      const b = await db.get('SELECT * FROM busy WHERE id = ?', Number(id));
      if (!b) return;
      await db.run('DELETE FROM busy WHERE id = ?', b.id);
      await note(user, `removed ${b.title} on ${b.first}`);
    }],
    // One tap for a meal made of several dishes.
    ['edit POST', '/api/eaten/all', async ({ body, user }) => {
      need(Array.isArray(body.planIds) && body.planIds.length <= 20, 'That meal should be a list.');
      for (const planId of body.planIds) await recordMeal({ planId, kind: oneOf(body.kind, ['ate', 'skipped'], 'That') }, user);
    }],
    ['edit POST', '/api/eaten/away', ({ body, user }) => markAway(body, user)],
    ['edit POST', '/api/eaten', ({ body, user }) => recordMeal(body, user)],
    ['edit DELETE', '/api/eaten/:id', async ({ id, user }) => {
      const { changes } = await db.run('DELETE FROM eaten WHERE id = ? AND user = ?', Number(id), user);
      need(changes, 'You can only change your own meals.', 403);
    }],

    ['edit POST', '/api/ideas/shuffle', ({ body }) => ideas(ideaWeek(body.start), true)],
    // One link becomes one recipe in the short form, on that week's ideas.
    ['edit POST', '/api/ideas/link', async ({ body, user }) => {
      const start = ideaWeek(body.start), url = link(body.url);
      need(url, 'Add a link.');
      const known = await db.get('SELECT id, title FROM recipes WHERE source_url = ? AND archived = 0', url);
      if (known) { await addIdea(start, known.id, user); return { ...known, known: true }; }
      const draft = await readLink(url);
      if (draft.guessed) return { draft };
      const id = await saveRecipe(draft, user);
      await addIdea(start, id, user);
      return { id, title: draft.title };
    }],
    ['edit DELETE', '/api/ideas/link', async ({ body }) => {
      const start = ideaWeek(body.start), { picks } = await ideas(start);
      await db.run('UPDATE ideas SET picks = ? WHERE week = ?', JSON.stringify(picks.filter((p) => p.recipeId !== Number(body.id))), start);
    }],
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
        // Remembered, so the week's meals can say it was bought rather than already there.
        await db.run("INSERT INTO shop_state (week, key, state, by) VALUES (?, ?, 'bought', ?) ON CONFLICT (week, key) DO UPDATE SET state = excluded.state, by = excluded.by", start, i.key, user);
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
    return { edit, method: how.replace('edit ', ''), pattern: new RegExp(`^${path.replace(':id', '(\\d{1,12})').replace(':name', '([0-9a-f]{24})')}$`), run };
  });

  const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data ?? { ok: true }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
  const cookie = (value, age, secure) => `meals=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;

  return async function handle(request, { ip = 'unknown', secure = false, as = null } = {}) {
    try {
      const url = new URL(request.url);
      const token = /(?:^|;\s*)meals=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
      const session = auth ? auth.readSession(token, config.secret) : as;
      const user = users.some((u) => u.id === session) ? session : null;

      let body = {};
      if (request.method !== 'GET') {
        // Requiring JSON means another website can't make a signed-in browser send an edit.
        need(/^application\/json\b/.test(request.headers.get('content-type') ?? ''), 'Send JSON.', 415);
        const raw = await request.text();
        need(raw.length < (url.pathname.endsWith('/photo') ? 900_000 : 200_000), 'That’s too much text.', 413);
        try { body = JSON.parse(raw || '{}'); } catch { need(false, 'That isn’t valid JSON.'); }
        need(body && typeof body === 'object' && !Array.isArray(body), 'That isn’t valid JSON.');
      }

      if (auth && request.method === 'POST' && url.pathname === '/api/login') {
        need(!limiter.blocked(ip), 'Too many tries. Wait 15 minutes and try again.', 429);
        const password = text(body.password, 200, 'The password');
        const match = config.users.find((u) => auth.checkPassword(password, u.password));
        if (!match) { limiter.fail(ip); need(false, 'That password didn’t match.', 401); }
        limiter.clear(ip);
        return json({ user: { id: match.id, name: match.name } }, 200, { 'set-cookie': cookie(auth.makeSession(match.id, config.secret), auth.SESSION_DAYS * 86400, secure) });
      }
      if (auth && request.method === 'POST' && url.pathname === '/api/logout') return json(null, 200, { 'set-cookie': cookie('', 0, secure) });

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
