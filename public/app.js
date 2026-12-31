const $ = (id) => document.getElementById(id);
const TABS = [['week', 'Week'], ['ideas', 'Ideas'], ['recipes', 'Recipes'], ['shopping', 'Shopping'], ['pantry', 'Pantry']];
const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];
const SLOTS = [...MEALS, ['snack', 'Snack']];
const NUTRIENTS = [['kcal', 'kcal'], ['protein', 'g protein'], ['carbs', 'g carbs'], ['fat', 'g fat'], ['fiber', 'g fiber']];
const PLACES = [['fridge', 'Fridge'], ['freezer', 'Freezer'], ['pantry', 'Pantry']];
const state = { user: null, users: [], recipes: [], start: null, search: '', fans: 'all' };

// Text always goes in as text nodes, so nothing typed or imported can run as code.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['value', 'checked', 'disabled', 'hidden'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

// The GitHub Pages version has no server, so the same app runs in the browser instead.
const hosted = 'hosted' in document.documentElement.dataset ? await import('./src/hosted.js').then((m) => m.start()) : null;

async function api(method, path, body) {
  if (hosted) {
    const { status, data } = await hosted.request(method, `/api/${path}`, body);
    if (status === 401 && state.user && path !== 'login') { state.user = null; drawTop(); }
    if (status >= 400) throw new Error(data.error ?? 'Something went wrong. Try again.');
    return data;
  }
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  } catch { throw new Error('Can’t reach the app. Check your connection.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.user && path !== 'login') { state.user = null; drawTop(); }
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.');
  return data;
}

let toastTimer;
function toast(message) { $('toast').textContent = message; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200); }

/** Runs an edit. Signed-out visitors get the sign-in sheet first. */
async function edit(run, done) {
  if (!state.user) return signIn();
  try { const result = await run(); if (done) toast(done); await draw(true); return result; } catch (e) { toast(e.message); await draw(true); }
}

// Dates are plain yyyy-mm-dd strings, worked out in the viewer's own time zone.
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (s, n = 0) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d + n); };
const add = (s, n) => iso(day(s, n));
const monday = (d) => iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)));
const show = (s, options) => day(s).toLocaleDateString(undefined, options);
const recipe = (id) => state.recipes.find((r) => r.id === id);
const who = (user) => state.users.findIndex((u) => u.id === user.id) + 1;

function sheet(title, build) {
  const dialog = h('dialog', { 'aria-label': title });
  const close = () => dialog.close();
  const body = h('div', { class: 'sheet' });
  dialog.append(body);
  const paint = (...content) => body.replaceChildren(h('div', { class: 'bar' }, h('h2', {}, title), h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, '✕')), ...content.flat(9).filter(Boolean));
  paint(...[build(close, paint)].flat());
  let downOutside = false;
  dialog.addEventListener('pointerdown', (e) => { downOutside = e.target === dialog; });
  dialog.addEventListener('click', (e) => { if (e.target === dialog && downOutside && !dialog.querySelector('form.big')) close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label, hint && h('small', {}, ` ${hint}`)), input);
const btn = (label, onclick, kind = '', props = {}) => h('button', { type: 'button', class: `btn ${kind}`, onclick, ...props }, label);

function form(onsubmit, ...children) {
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const el = h('form', { class: 'sheet-form' }, ...children, error);
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const go = el.querySelector('[type=submit]');
    go.disabled = true; error.hidden = true;
    try { await onsubmit(); } catch (x) { error.textContent = x.message; error.hidden = false; }
    go.disabled = false;
  });
  return el;
}

function signIn() {
  sheet('Sign in to make changes', (close) => {
    const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', autocapitalize: 'none', required: true, autofocus: true });
    return form(async () => {
      ({ user: state.user, users: state.users } = { users: state.users, ...await api('POST', 'login', { password: password.value }) });
      close(); drawTop(); await draw(); toast(`Hi, ${state.user.name}`);
    }, field('Your password', password), h('button', { type: 'submit', class: 'btn main' }, 'Sign in'));
  });
}

function drawTop() {
  $('top').replaceChildren(h('span', { class: 'name' }, h('img', { src: 'icon.svg', alt: '' }), 'Meals for Two'),
    state.user ? h('span', { class: `stem p${who(state.user)}` }, state.user.name) : null,
    state.user ? h('button', { onclick: async () => { await api('POST', 'logout').catch(() => {}); state.user = null; drawTop(); draw(); } }, 'Sign out') : h('button', { onclick: signIn }, 'Sign in'));
  for (const n of [...$('top').childNodes]) if (n.nodeType === 3 && n.data === 'null') n.remove();
}

function weekHead(title) {
  const now = monday(new Date());
  const range = `${show(state.start, { month: 'short', day: 'numeric' })} – ${show(add(state.start, 6), { month: 'short', day: 'numeric' })}`;
  const go = (n) => () => { state.start = add(state.start, n); draw(); };
  return h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'weeknav' },
    btn('‹', go(-7), '', { 'aria-label': 'Previous week' }),
    btn(state.start === now ? `This week, ${range}` : range, () => { state.start = now; draw(); }, 'quiet num', { title: 'Go to this week' }),
    btn('›', go(7), '', { 'aria-label': 'Next week' })));
}

const facts = (r) => h('div', { class: 'facts num' }, r.minutes && h('span', {}, `${r.minutes} min`), h('span', {}, `Serves ${r.servings}`),
  r.nutrition && h('span', {}, `${r.nutritionFrom === 'estimate' ? 'about ' : ''}${r.nutrition.kcal} kcal`), r.nutrition && h('span', {}, `${r.nutrition.protein} g protein`));

function hearts(r) {
  return state.users.map((u, i) => {
    const mine = state.user?.id === u.id, value = r.ratings[u.id] ?? 0;
    const set = (v) => () => edit(() => api('PUT', `recipes/${r.id}/rating`, { value: v }));
    return [
      h('button', { class: `who p${i + 1} ${value > 0 ? 'on' : ''}`, disabled: !mine, 'aria-pressed': String(value > 0), 'aria-label': `${u.name} likes this`, onclick: set(value > 0 ? 0 : 1) }, `${value > 0 ? '♥' : value < 0 ? '✕' : '♡'} ${u.name}`),
      mine && value <= 0 && h('button', { class: 'who', 'aria-pressed': String(value < 0), onclick: set(value < 0 ? 0 : -1) }, value < 0 ? 'Undo skip' : 'Not for me'),
    ];
  });
}

// Week
async function drawWeek() {
  const { plan, eaten } = await api('GET', `week?start=${state.start}`);
  const today = iso(new Date());
  const days = Array.from({ length: 7 }, (_, i) => add(state.start, i));
  const total = (user, rows) => {
    const own = rows.filter((e) => e.user === user.id && e.nutrition);
    return own.length ? Object.fromEntries(NUTRIENTS.map(([n]) => [n, own.reduce((s, e) => s + e.nutrition[n], 0)])) : null;
  };
  const line = (t) => `${t.kcal.toLocaleString()} kcal, ${t.protein} g protein, ${t.fiber} g fiber`;

  const mealCard = (p) => h('div', { class: 'meal' },
    recipe(p.recipeId) ? h('button', { class: 'title', onclick: () => openRecipe(p.recipeId) }, p.title) : h('div', { class: 'title' }, p.title),
    p.ingredients?.length > 0 && stockButton(p),
    state.user && h('div', { class: 'foot' }, state.users.map((u, i) => {
      const row = eaten.find((e) => e.planId === p.id && e.user === u.id), mine = u.id === state.user.id;
      if (row) return h('button', { class: `who p${i + 1} ${row.kind === 'ate' ? 'on' : 'off'}`, disabled: !mine, title: mine ? 'Undo' : `Only ${u.name} can change this`, onclick: () => edit(() => api('DELETE', `eaten/${row.id}`)) }, said(u, row));
      return mine && [
        h('button', { class: `who p${i + 1}`, 'aria-label': `I ate ${p.title}`, onclick: () => edit(() => api('POST', 'eaten', { planId: p.id })) }, 'Ate'),
        h('button', { class: 'who', 'aria-label': `I skipped ${p.title}`, onclick: () => edit(() => api('POST', 'eaten', { planId: p.id, kind: 'skipped' })) }, p.date > today ? 'Skipping' : 'Skipped'),
        h('button', { class: 'who', 'aria-label': `Ate out instead of ${p.title}`, onclick: () => ateOut({ planId: p.id }) }, 'Ate out')];
    }),
    h('button', { class: 'icon x', 'aria-label': `Servings and options for ${p.title}`, onclick: () => planOptions(p) }, '⋯')));

  const said = (u, e) => (e.kind === 'skipped' ? `${u.name} skipped` : e.kind === 'out' ? `${u.name} ate out${e.title === 'Ate out' ? '' : `: ${e.title}`}` : `✓ ${u.name} ate`);
  const extra = (e) => h('div', { class: 'meal' }, h('div', { class: 'title' }, e.kind === 'skipped' ? 'Skipped' : e.kind === 'out' && e.title !== 'Ate out' ? `Ate out: ${e.title}` : e.title), h('div', { class: 'foot small' },
    h('span', { class: `stem p${who({ id: e.user })}` }, `${state.users.find((u) => u.id === e.user)?.name ?? ''}${e.nutrition ? `, ${e.nutrition.kcal} kcal` : ''}`),
    e.user === state.user?.id && h('button', { class: 'icon x', 'aria-label': `Remove ${e.title}`, onclick: () => edit(() => api('DELETE', `eaten/${e.id}`)) }, '✕')));
  const loose = (d, slot) => eaten.filter((e) => e.date === d && e.slot === slot && !plan.some((p) => p.id === e.planId));

  const averages = state.users.map((u) => {
    const each = days.map((d) => total(u, eaten.filter((e) => e.date === d))).filter(Boolean);
    const unknown = eaten.some((e) => e.user === u.id && e.kind !== 'skipped' && !e.nutrition);
    return each.length ? [u, Object.fromEntries(NUTRIENTS.map(([n]) => [n, Math.round(each.reduce((s, t) => s + t[n], 0) / each.length)])), each.length, unknown] : null;
  }).filter(Boolean);

  return [weekHead('The week'),
    !plan.length && h('div', { class: 'empty' }, h('h2', {}, 'Nothing planned yet'), h('p', {}, 'Start from this week’s ideas, or add meals to the days below.'), h('a', { class: 'btn main', href: '#ideas' }, 'See ideas')),
    averages.length > 0 && h('p', { class: 'totals averages' }, averages.map(([u, t, n, unknown]) => h('span', { class: `stem p${who(u)}` }, `${u.name}, daily average over ${n} day${n > 1 ? 's' : ''}: ${line(t)}${unknown ? ', not counting meals without calories' : ''}`))),
    h('div', {}, days.map((d) => h('div', { class: `day ${d === today ? 'today' : ''}` },
      h('div', { class: 'date' }, h('b', {}, show(d, { weekday: 'long' })), h('span', { class: 'soft num' }, show(d, { month: 'short', day: 'numeric' }))),
      h('div', { class: 'slots' }, SLOTS.map(([slot, label]) => {
        const planned = plan.filter((p) => p.date === d && p.slot === slot), others = loose(d, slot);
        if (slot === 'snack' && !planned.length && !others.length) return null;
        return h('div', { class: 'slot' }, h('div', { class: 'label' }, label), planned.map(mealCard), others.map(extra),
          !planned.length && !others.length && (state.user ? h('button', { class: 'add', 'aria-label': `Add ${label.toLowerCase()} on ${show(d, { weekday: 'long' })}`, onclick: () => pickMeal(d, slot) }, '+ Add') : h('span', { class: 'soft small' }, 'Open')));
      })),
      state.user && h('div', { class: 'totals' }, state.users.map((u) => { const t = total(u, eaten.filter((e) => e.date === d)); return t && h('span', { class: `stem p${who(u)} num` }, line(t)); }),
        h('button', { class: 'btn quiet small', onclick: () => pickMeal(d, 'dinner') }, 'Add another meal or snack'))))),
    state.user && h('details', { ontoggle: async (e) => {
      if (!e.target.open || e.target.children.length > 1) return;
      const { activity } = await api('GET', 'activity');
      e.target.append(activity.length ? h('ul', { class: 'list' }, activity.map((a) => h('li', {}, h('span', { class: 'what' }, h('span', { class: `stem p${who({ id: a.user })}` }), h('span', { class: 'txt' }, `${state.users.find((u) => u.id === a.user)?.name ?? 'Someone'} ${a.text.replace(/\d{4}-\d\d-\d\d/, (s) => show(s, { weekday: 'short', month: 'short', day: 'numeric' }))}`, h('small', {}, new Date(a.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))))))) : h('p', { class: 'soft' }, 'Nothing yet.'));
    } }, h('summary', {}, 'Recent changes'))];
}

const counts = (items) => Object.fromEntries(['need', 'bought', 'have'].map((s) => [s, items.filter((i) => i.status === s).length]));
function stockButton(p) {
  const n = counts(p.ingredients);
  const words = [n.need && `${n.need} to buy`, n.bought && `${n.bought} bought`, n.have && `${n.have} at home`].filter(Boolean).join(', ');
  return h('button', { class: `stock ${n.need ? '' : 'ready'}`, 'aria-label': `Ingredients for ${p.title}: ${words}`, onclick: () => ingredientCheck(p) }, n.need ? words : `✓ Have everything${n.bought ? ` (${words})` : ''}`);
}

/** What's at home, bought or still to buy for one planned meal. */
function ingredientCheck(p, added) {
  sheet(p.title, (close, paint) => {
    const start = monday(day(p.date));
    const mark = (key, value) => async () => {
      if (!state.user) { close(); return signIn(); }
      try {
        await api('PUT', 'shopping/state', { start, key, state: value });
        const fresh = (await api('GET', `week?start=${start}`)).plan.find((x) => x.id === p.id);
        if (fresh?.ingredients) { p = fresh; paint(...view()); }
        await draw(true);
      } catch (e) { toast(e.message); }
    };
    const view = () => {
      const n = counts(p.ingredients);
      const part = (status, label, action) => n[status] > 0 && h('section', {}, h('h3', {}, `${label} (${n[status]})`), h('ul', { class: 'list' }, p.ingredients.filter((i) => i.status === status).map((i) => h('li', {}, h('span', { class: 'what' }, h('span', { class: 'txt' }, i.line)), state.user && action(i)))));
      const small = (label, i, value) => btn(label, mark(i.key, value), 'quiet small', { 'aria-label': `${label}: ${i.line}` });
      return [added && h('p', { role: 'status' }, 'Added to the week.'),
        h('p', {}, n.need ? `You still need ${n.need} of ${p.ingredients.length} ingredients. They’re on the shopping list.` : 'You have everything for this one.'),
        part('need', 'Still need', (i) => [small('Have it', i, 'skip'), small('Bought', i, 'checked')]), part('bought', 'Bought', (i) => small('Need it', i, 'need')), part('have', 'Already have', (i) => small('Need it', i, 'need')),
        h('p', { class: 'small soft' }, 'The pantry knows what you have, not how much, so check there’s enough.'),
        h('div', { class: 'row' }, btn('Done', close, 'main'), n.need > 0 && btn('Shopping list', () => { close(); state.start = start; if (location.hash === '#shopping') draw(); else location.hash = 'shopping'; }))];
    };
    return view();
  });
}

function ateOut(meal) {
  sheet('Ate out', (close) => {
    const other = state.users.find((u) => u.id !== state.user.id);
    const title = h('input', { placeholder: 'Thai place, pizza…', maxlength: 200 }), both = h('input', { type: 'checkbox' });
    const kcal = h('input', { type: 'number', min: 0, max: 10000, inputmode: 'numeric' }), protein = h('input', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' });
    return form(async () => {
      await api('POST', 'eaten', { ...meal, kind: 'out', title: title.value, both: both.checked, nutrition: kcal.value || protein.value ? { kcal: kcal.value || 0, protein: protein.value || 0 } : null });
      close(); await draw(true);
    }, field('Where or what', title, 'optional'), other && h('div', { class: 'chips' }, h('label', {}, both, `${other.name} too`)),
    h('div', { class: 'grid2' }, field('Your calories', kcal, 'if known'), field('Your protein (g)', protein, 'if known')), h('button', { type: 'submit', class: 'btn main' }, 'Save'));
  });
}

function planOptions(p) {
  sheet(p.title, (close) => {
    const servings = h('input', { type: 'number', min: .5, max: 50, step: .5, value: p.servings, inputmode: 'decimal' });
    return form(async () => { await api('PATCH', `plan/${p.id}`, { servings: servings.value }); close(); await draw(true); },
      field('Servings to cook', servings, 'The shopping list follows this.'),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, 'Save'),
        btn('Take off the plan', () => { close(); edit(() => api('DELETE', `plan/${p.id}`), 'Taken off the plan'); }, 'bad')));
  });
}

function pickMeal(date, slot, fixed) {
  if (!state.user) return signIn();
  const chosen = fixed && recipe(fixed);
  sheet(chosen ? `Plan ${chosen.title}` : 'Add a meal', (close) => {
    const dates = Array.from({ length: 7 }, (_, i) => add(state.start, i));
    const when = h('select', {}, dates.map((d) => h('option', { value: d }, show(d, { weekday: 'long', month: 'short', day: 'numeric' }))));
    when.value = date ?? dates[0];
    const meal = h('select', {}, SLOTS.map(([v, l]) => h('option', { value: v }, l)));
    meal.value = slot;
    const top = h('div', { class: 'grid2' }, field('Day', when), field('Meal', meal));
    const plan = async (body) => {
      const { id } = await api('POST', 'plan', { date: when.value, slot: meal.value, ...body });
      close();
      const made = body.recipeId && (await api('GET', `week?start=${monday(day(when.value))}`)).plan.find((p) => p.id === id);
      if (made?.ingredients?.length) ingredientCheck(made, true); else toast('Added to the week');
      await draw(true);
    };
    if (chosen) {
      const servings = h('input', { type: 'number', min: .5, max: 50, step: .5, value: chosen.servings, inputmode: 'decimal' });
      top.append(field('Servings', servings));
      return form(() => plan({ recipeId: chosen.id, servings: servings.value }), top, h('button', { type: 'submit', class: 'btn main' }, 'Add to the week'));
    }
    const found = h('div', {});
    const search = h('input', { type: 'search', placeholder: 'Search recipes', 'aria-label': 'Search recipes', oninput: () => fill() });
    const fill = () => {
      const q = search.value.trim().toLowerCase();
      const hits = state.recipes.filter((r) => (q ? matches(r, q) : r.slots.includes(meal.value))).sort((a, b) => love(b) - love(a)).slice(0, 12);
      found.replaceChildren(...hits.map((r) => h('button', { type: 'button', class: 'pick', onclick: () => plan({ recipeId: r.id }).catch((e) => toast(e.message)) }, h('span', {}, `${love(r) > 0 ? '♥ ' : ''}${r.title}`), h('span', { class: 'soft small num' }, r.minutes ? `${r.minutes} min` : ''))),
        ...(hits.length ? [] : [h('p', { class: 'soft' }, 'No recipes match.')]));
    };
    meal.addEventListener('change', fill);
    fill();
    const title = h('input', { placeholder: 'Leftovers, sandwiches…', required: true, maxlength: 200 });
    const kcal = h('input', { type: 'number', min: 0, max: 10000, inputmode: 'numeric' }), protein = h('input', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' });
    const ate = h('input', { type: 'checkbox' });
    const notHome = h('div', { class: 'row' }, btn('I’m skipping this meal', async () => {
      try { await api('POST', 'eaten', { date: when.value, slot: meal.value, kind: 'skipped' }); close(); await draw(true); } catch (e) { toast(e.message); }
    }), btn('Ate out', () => { close(); ateOut({ date: when.value, slot: meal.value }); }));
    return [top, notHome, search, found, h('details', {}, h('summary', {}, 'Something without a recipe'), form(async () => {
      if (!ate.checked) return plan({ title: title.value });
      await api('POST', 'eaten', { date: when.value, slot: meal.value, title: title.value, nutrition: kcal.value || protein.value ? { kcal: kcal.value || 0, protein: protein.value || 0 } : null });
      close(); toast('Recorded'); await draw(true);
    }, field('What is it?', title), h('div', { class: 'chips' }, h('label', {}, ate, `Only for ${state.user.name}, already eaten`)),
    h('div', { class: 'grid2' }, field('Calories', kcal, 'if eaten'), field('Protein (g)', protein, 'if eaten')), h('button', { type: 'submit', class: 'btn main' }, 'Add')))];
  });
}

// Ideas
async function drawIdeas() {
  const [{ picks, avoid }, { plan }] = await Promise.all([api('GET', `ideas?start=${state.start}`), api('GET', `week?start=${state.start}`)]);
  const group = ([slot, label]) => {
    const rows = picks.filter((p) => p.slot === slot);
    return rows.length > 0 && h('section', {}, h('h2', {}, label), h('div', { class: 'cards' }, rows.map(({ recipeId, reasons, addedBy }) => {
      const r = recipe(recipeId), on = plan.find((p) => p.recipeId === recipeId);
      if (!r) return null;
      return h('article', { class: 'card' }, h('button', { class: 'title', onclick: () => openRecipe(r.id) }, r.title), h('p', { class: 'why' }, `${reasons.join('. ')}.`), facts(r),
        h('div', { class: 'foot' }, on ? h('span', { class: 'small' }, `✓ Planned for ${show(on.date, { weekday: 'long' })}`) : btn('Add to week', () => pickMeal(null, slot, r.id), 'main'), hearts(r),
          addedBy && h('button', { class: 'icon', 'aria-label': `Take ${r.title} off the ideas`, title: 'Take off the ideas', onclick: () => edit(() => api('DELETE', 'ideas/link', { start: state.start, id: r.id })) }, '✕')));
    })));
  };
  return [weekHead('Ideas for the week'),
    h('div', { class: 'row lead-row' }, btn('Add from recipe links', () => (state.user ? addLinks() : signIn()), 'main')),
    h('p', { class: 'lead' }, 'Picked from your recipes using what you’ve hearted, what’s in the pantry, and what you haven’t had lately.'),
    [MEALS[2], MEALS[1], MEALS[0], ['snack', 'Snacks and extras']].map(group),
    h('section', { class: 'row' }, btn('Show different ideas', () => edit(() => api('POST', 'ideas/shuffle', { start: state.start }), 'New ideas'))),
    h('section', {}, h('h2', {}, 'Won’t eat'), h('p', { class: 'soft' }, avoid.length ? `Ideas skip: ${avoid.join(', ')}.` : 'Nothing listed, so every recipe can come up.'),
      btn('Change', () => (state.user ? editAvoid(avoid) : signIn()), 'quiet'))];
}

function addLinks() {
  sheet('Add ideas from recipe links', (close, paint) => {
    const links = h('textarea', { placeholder: 'https://…\nhttps://…', inputmode: 'url', autocapitalize: 'none', autofocus: true, required: true });
    const start = state.start;
    return form(async () => {
      const urls = [...new Set(links.value.match(/https?:\/\/[^\s<>"]+/g) ?? [])];
      if (!urls.length) throw new Error('Paste at least one link that starts with https://.');
      if (urls.length > 10) throw new Error('Add up to 10 links at a time.');
      const list = h('ul', { class: 'list' }), rows = urls.map((url) => {
        const text = h('span', { class: 'txt' }, new URL(url).hostname.replace(/^www\./, ''), h('small', {}, hosted ? 'Reading. This can take a minute…' : 'Reading…'));
        const li = h('li', {}, h('span', { class: 'what' }, text));
        list.append(li);
        return { url, li, say: (title, detail, action) => { text.replaceChildren(title, h('small', {}, detail)); if (action) li.append(action); } };
      });
      if (hosted) hosted.warm(urls);
      const done = btn('Done', close, 'main');
      paint(h('div', { role: 'status' }, list), h('div', { class: 'row' }, done));
      for (const { url, say } of rows) {
        try {
          const r = await api('POST', 'ideas/link', { start, url });
          if (r.draft) say(r.draft.title, 'This page was hard to read, so check it before saving.', btn('Check it', () => { close(); editRecipe(r.draft, true, start); }, 'quiet small'));
          else say(r.title, r.known ? 'You already had this one. It’s in the ideas now.' : 'Added to the ideas.', btn('View', () => { close(); openRecipe(r.id); }, 'quiet small'));
        } catch (e) { say(new URL(url).hostname.replace(/^www\./, ''), e.message, btn('Paste it', () => { close(); importRecipe(url, start); }, 'quiet small')); }
        await draw(true);
      }
    }, field('Recipe links', links, 'One per line.'), h('p', { class: 'small soft' }, 'Each one is cut down to the ingredients, a few short steps and nutrition, and goes on this week’s ideas. The link to the original is kept.'),
    h('button', { type: 'submit', class: 'btn main' }, 'Add to ideas'));
  });
}

function editAvoid(avoid) {
  sheet('Won’t eat', (close) => {
    const words = h('input', { value: avoid.join(', '), placeholder: 'shellfish, cilantro', autocapitalize: 'none' });
    return form(async () => {
      await api('PUT', 'avoid', { words: words.value.split(',') });
      await api('POST', 'ideas/shuffle', { start: state.start });
      close(); toast('Saved, with new ideas'); await draw(true);
    }, field('Foods, separated by commas', words, 'Groups work too: nuts, dairy, fish, shellfish, meat, gluten, soy.'),
    h('p', { class: 'small soft' }, 'This goes by ingredient names, so don’t rely on it for a serious allergy.'), h('button', { type: 'submit', class: 'btn main' }, 'Save'));
  });
}

// Recipes
const love = (r) => Object.values(r.ratings).reduce((s, v) => s + v, 0);
const matches = (r, q) => q.split(/\s+/).every((w) => [r.title, ...r.tags, ...r.ingredients].join(' ').toLowerCase().includes(w));
async function drawRecipes() {
  const grid = h('div', { class: 'cards' });
  const fans = (r) => state.users.filter((u) => r.liked[u.id]);
  const mode = () => (state.fans === 'all' ? null : state.fans === 'both' ? state.users : state.users.filter((u) => u.id === state.fans));
  const history = (r) => mode().map((u) => { // when each person hearted it, and how often they've had it
    const had = r.had[u.id];
    return h('p', { class: `stem p${who(u)} small` }, `${u.name} hearted it ${show(r.liked[u.id], { month: 'short', day: 'numeric', year: 'numeric' })}${had ? `. Had it ${had.times === 1 ? 'once' : `${had.times} times`}, last on ${show(had.last, { month: 'short', day: 'numeric' })}` : ''}`);
  });
  const newest = (r) => mode().map((u) => r.liked[u.id]).sort().at(-1);
  const tabs = h('div', { class: 'row fans', role: 'group', 'aria-label': 'Show' });
  const fill = () => {
    if (state.users.length) tabs.replaceChildren(...[['all', 'All recipes'], ...state.users.map((u) => [u.id, `${u.name}’s favorites`]), ['both', 'Both of you']].map(([id, label]) => {
      const n = id === 'all' ? state.recipes.length : state.recipes.filter((r) => (id === 'both' ? fans(r).length === state.users.length : r.liked[id])).length;
      return h('button', { class: `btn small ${state.fans === id ? 'chosen' : ''}`, 'aria-pressed': String(state.fans === id), onclick: () => { state.fans = id; fill(); } }, `${label} (${n})`);
    }));
    const q = state.search.trim().toLowerCase();
    const rows = state.recipes.filter((r) => (!q || matches(r, q)) && (!mode() || mode().every((u) => r.liked[u.id]))).sort((a, b) => (mode() ? newest(b).localeCompare(newest(a)) : 0) || love(b) - love(a) || a.title.localeCompare(b.title));
    grid.replaceChildren(...rows.map((r) => h('article', { class: 'card' }, h('button', { class: 'title', onclick: () => openRecipe(r.id) }, r.title), facts(r), mode() && history(r), h('div', { class: 'foot' }, hearts(r)))),
      ...(rows.length ? [] : [h('p', { class: 'soft' }, mode() && !q ? 'No favorites here yet. Tap a heart on any recipe to add one.' : 'No recipes match. Try an ingredient, such as fennel.')]));
  };
  fill();
  const guard = (run) => () => (state.user ? run() : signIn());
  return [h('div', { class: 'head' }, h('h1', {}, 'Recipes'), btn('Import', guard(() => importRecipe())), btn('Add a recipe', guard(() => editRecipe({})), 'main')),
    h('div', { class: 'inline' }, h('input', { class: 'search', type: 'search', value: state.search, placeholder: 'Search by name or ingredient', 'aria-label': 'Search recipes', oninput: (e) => { state.search = e.target.value; fill(); } })), tabs, grid];
}

function openRecipe(id) {
  const r = recipe(id);
  if (!r) return;
  sheet(r.title, (close) => [facts(r), h('div', { class: 'row' }, hearts(r).flat().filter(Boolean).map((b) => { b.addEventListener('click', close); return b; })),
    r.nutrition && h('div', {}, h('div', { class: 'nut' }, NUTRIENTS.map(([n, l]) => h('div', {}, h('b', {}, r.nutrition[n]), l))), h('p', { class: 'small soft' }, r.nutritionFrom === 'estimate' ? 'Per serving, estimated from the ingredients.' : 'Per serving, as entered or given by the source.')),
    h('h3', {}, 'Ingredients'), h('ul', { class: 'plain' }, r.ingredients.map((i) => h('li', {}, i))),
    r.steps.length > 0 && [h('h3', {}, 'Method'), h('ol', {}, r.steps.map((s) => h('li', {}, s)))], r.stepsHidden && h('p', { class: 'soft' }, 'The method is on the original site.'),
    r.notes && [h('h3', {}, 'Notes'), h('p', {}, r.notes)], r.sourceUrl && h('p', {}, h('a', { href: r.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Original recipe')),
    h('div', { class: 'row' }, btn('Add to week', () => { close(); pickMeal(null, r.slots[0], r.id); }, 'main'), state.user && btn('Edit', () => { close(); editRecipe(r); }))].flat(9));
}

function importRecipe(from = '', ideaWeek) {
  sheet('Import a recipe', (close) => {
    const url = h('input', { type: 'url', placeholder: 'https://', inputmode: 'url', value: from });
    const text = h('textarea', { placeholder: 'Title\nIngredients\n1 can chickpeas\n…\nMethod\n…' });
    return form(async () => {
      if (!url.value.trim() && !text.value.trim()) throw new Error('Add a link or paste the recipe.');
      const { draft } = await api('POST', 'import', text.value.trim() ? { text: text.value } : { url: url.value });
      if (text.value.trim() && url.value.trim()) draft.sourceUrl = url.value.trim();
      close(); editRecipe(draft, true, ideaWeek);
    }, field('Link to a recipe', url), field('Or paste the recipe', text, 'For sites that block imports, such as NYT Cooking.'), h('button', { type: 'submit', class: 'btn main' }, 'Read it'));
  });
}

function editRecipe(r, imported, ideaWeek) {
  sheet(r.id ? 'Edit recipe' : imported ? 'Check and save' : 'Add a recipe', (close) => {
    const input = (value, props = {}) => h('input', { value: value ?? '', ...props });
    const area = (value, props) => { const t = h('textarea', props); t.value = value; return t; };
    const f = {
      title: input(r.title, { required: true, maxlength: 200 }), servings: input(r.servings ?? 2, { type: 'number', min: .5, max: 50, step: .5, required: true, inputmode: 'decimal' }),
      minutes: input(r.minutes, { type: 'number', min: 1, max: 6000, inputmode: 'numeric' }), ingredients: area((r.ingredients ?? []).join('\n'), { rows: 8 }), steps: area((r.steps ?? []).join('\n'), { rows: 6 }),
      tags: input((r.tags ?? []).join(', '), { autocapitalize: 'none' }), sourceUrl: input(r.sourceUrl, { type: 'url' }), notes: area(r.notes ?? '', { rows: 2 }),
    };
    const slots = SLOTS.map(([v, l]) => [v, l, h('input', { type: 'checkbox', checked: (r.slots ?? ['dinner']).includes(v) })]);
    const own = Boolean(r.nutrition && r.nutritionFrom !== 'estimate');
    const numbers = NUTRIENTS.map(([n, l]) => [n, l, input(own ? r.nutrition[n] : '', { type: 'number', min: 0, max: 10000, inputmode: 'numeric' })]);
    const rows = (el) => el.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const estimate = h('p', { class: 'small soft', role: 'status' });
    const el = form(async () => {
      const typed = numbers.some(([, , i]) => i.value !== '');
      const body = { title: f.title.value, servings: f.servings.value, minutes: f.minutes.value || null, ingredients: rows(f.ingredients), steps: rows(f.steps), tags: f.tags.value.split(','), sourceUrl: f.sourceUrl.value, notes: f.notes.value,
        slots: slots.filter(([, , c]) => c.checked).map(([v]) => v), nutrition: typed ? Object.fromEntries(numbers.map(([n, , i]) => [n, i.value || 0])) : null };
      await (r.id ? api('PUT', `recipes/${r.id}`, body) : api('POST', 'recipes', { ...body, ideaWeek }));
      close(); toast('Recipe saved'); await draw(true);
    }, field('Title', f.title), h('div', { class: 'grid2' }, field('Servings', f.servings), field('Minutes', f.minutes)),
    h('div', { class: 'chips' }, slots.map(([, l, c]) => h('label', {}, c, l))),
    field('Ingredients', f.ingredients, 'One per line, with amounts.'), field('Method', f.steps, 'One step per line.'),
    h('details', { open: own }, h('summary', {}, 'Nutrition per serving'), h('p', { class: 'small soft' }, 'Leave these empty to have them estimated from the ingredients.'), h('div', { class: 'grid2' }, numbers.map(([, l, i]) => field(l === 'kcal' ? 'Calories' : l.replace('g ', '').replace(/^./, (c) => c.toUpperCase()) + ' (g)', i))),
      h('div', { class: 'row' }, btn('Check the estimate', async () => {
        try {
          const { perServing: p, skipped } = await api('POST', 'estimate', { ingredients: rows(f.ingredients), servings: f.servings.value });
          estimate.textContent = `About ${p.kcal} kcal, ${p.protein} g protein, ${p.carbs} g carbs, ${p.fat} g fat, ${p.fiber} g fiber.${skipped.length ? ` Not counted: ${skipped.join('; ')}.` : ''}`;
        } catch (e) { estimate.textContent = e.message; }
      })), estimate),
    field('Tags', f.tags, 'Separated by commas.'), field('Link', f.sourceUrl), field('Notes', f.notes),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, 'Save recipe'),
      r.id && btn('Remove', (e) => { if (e.target.dataset.sure) { close(); edit(() => api('DELETE', `recipes/${r.id}`), 'Recipe removed'); } else { e.target.dataset.sure = 1; e.target.textContent = 'Remove it for both of you?'; } }, 'bad')));
    el.classList.add('big');
    return el;
  });
}

// Shopping
async function drawShopping() {
  const { items, aisles } = await api('GET', `shopping?start=${state.start}`);
  const need = items.filter((i) => !i.have), have = items.filter((i) => i.have), ticked = need.filter((i) => i.checked).length;
  const mark = (i, value) => edit(() => (i.id ? api('PATCH', `shopping/${i.id}`, { checked: value === 'checked' }) : api('PUT', 'shopping/state', { start: state.start, key: i.key, state: value })));
  const name = h('input', { placeholder: 'Add something else', 'aria-label': 'Add something to the list', maxlength: 120, required: true });
  const row = (i) => h('li', { class: i.checked ? 'done' : '' }, h('label', {}, h('input', { type: 'checkbox', checked: i.checked, onchange: (e) => mark(i, e.target.checked ? 'checked' : 'auto') }),
    h('span', { class: 'txt' }, h('span', { class: 'cap' }, i.name), (i.recipes.length > 0 || i.low || i.addedBy) && h('small', {}, i.recipes.length ? i.recipes.join(', ') : i.low ? 'Running low' : `Added by ${i.addedBy}`)), h('span', { class: 'amt' }, i.amount)),
  i.id ? h('button', { class: 'icon', 'aria-label': `Remove ${i.name}`, onclick: () => edit(() => api('DELETE', `shopping/${i.id}`)) }, '✕')
    : !i.checked && h('button', { class: 'btn quiet small', onclick: () => mark(i, 'skip') }, 'Have it'));
  return [weekHead('Shopping'),
    h('form', { class: 'inline', onsubmit: (e) => { e.preventDefault(); const v = name.value; edit(() => api('POST', 'shopping', { name: v })); } }, name, h('button', { class: 'btn main' }, 'Add')),
    !need.length && h('div', { class: 'empty' }, h('h2', {}, 'Nothing to buy'), h('p', {}, have.length ? 'You have everything this week’s meals need.' : 'Plan some meals and their ingredients show up here.')),
    h('div', { class: 'shop' }, aisles.map(([id, label]) => { const rows = need.filter((i) => i.aisle === id); return rows.length > 0 && h('section', {}, h('h2', {}, label), h('ul', { class: 'list' }, rows.map(row))); })),
    ticked > 0 && h('div', { class: 'sticky' }, btn(`Put ${ticked} ticked item${ticked > 1 ? 's' : ''} in the pantry`, () => edit(() => api('POST', 'shopping/finish', { start: state.start }), 'Pantry updated'), 'main')),
    have.length > 0 && h('details', {}, h('summary', {}, `Already have (${have.length})`), h('p', { class: 'small soft' }, 'Check there’s enough for these amounts.'), h('ul', { class: 'list' }, have.map((i) => h('li', {}, h('span', { class: 'what' }, h('span', { class: 'txt cap' }, i.name), h('span', { class: 'amt' }, i.amount)), btn('Buy more', () => mark(i, 'need'), 'quiet small')))))];
}

// Pantry
async function drawPantry() {
  const { items } = await api('GET', 'pantry');
  const name = h('input', { placeholder: 'Eggs, quinoa, frozen peas…', 'aria-label': 'What do you have?', maxlength: 120, required: true });
  const place = h('select', { 'aria-label': 'Where it goes' }, h('option', { value: '' }, 'Usual spot'), PLACES.map(([v, l]) => h('option', { value: v }, l)));
  const row = (p) => h('li', {}, h('span', { class: 'what' }, h('span', { class: 'txt' }, h('span', { class: 'cap' }, p.name), (p.amount || p.low) && h('small', {}, [p.low && 'Running low, on the shopping list', p.amount && `Last bought: ${p.amount}`].filter(Boolean).join('. ')))),
    btn(p.low ? 'Got more' : 'Low', () => edit(() => api('PATCH', 'pantry', { key: p.key, low: !p.low })), 'quiet small', { 'aria-label': p.low ? `Got more ${p.name}` : `${p.name} is running low` }), h('button', { class: 'icon', 'aria-label': `Used up ${p.name}`, title: 'Used up', onclick: () => edit(() => api('DELETE', 'pantry', { key: p.key }), `${p.name} removed`) }, '✕'));
  return [h('div', { class: 'head' }, h('h1', {}, 'What we have')),
    h('form', { class: 'inline', onsubmit: (e) => { e.preventDefault(); const names = name.value.split(',').map((s) => s.trim()).filter(Boolean), where = place.value || undefined; edit(async () => { for (const n of names) await api('POST', 'pantry', { name: n, place: where }); }); } }, name, place, h('button', { class: 'btn main' }, 'Add')),
    !items.length && h('div', { class: 'empty' }, h('h2', {}, 'The pantry is empty'), h('p', {}, 'Add what’s in the fridge, freezer and cupboards, separated by commas. It stays off the shopping list and shapes the weekly ideas.')),
    h('div', { class: 'shop' }, PLACES.map(([id, label]) => { const rows = items.filter((p) => p.place === id); return rows.length > 0 && h('section', {}, h('h2', {}, label), h('ul', { class: 'list' }, rows.map(row))); }))];
}

const VIEWS = { week: drawWeek, ideas: drawIdeas, recipes: drawRecipes, shopping: drawShopping, pantry: drawPantry };
const current = () => (VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'week');
let turn = 0;
async function draw(stay) {
  const mine = ++turn, tab = current();
  $('tabs').replaceChildren(...TABS.map(([id, label]) => h('a', { href: `#${id}`, 'aria-current': id === tab ? 'page' : null }, label)));
  try {
    state.recipes = (await api('GET', 'recipes')).recipes;
    const view = await VIEWS[tab]();
    if (mine !== turn) return; // a newer screen has already been asked for
    const y = scrollY, focused = document.activeElement?.closest?.('main') && document.activeElement.getAttribute('aria-label');
    if (hosted && !state.user) view.unshift(h('p', { class: 'lead guest' }, 'These are the starter recipes. Sign in to see your own week, pantry and shopping list.'));
    $('main').replaceChildren(...view.flat(9).filter((v) => v instanceof Node));
    document.title = `${TABS.find(([id]) => id === tab)[1]} · Meals for Two`;
    scrollTo(0, stay ? y : 0);
    if (stay && focused) [...$('main').querySelectorAll('[aria-label]')].find((e) => e.getAttribute('aria-label') === focused)?.focus({ preventScroll: true });
  } catch (e) {
    if (mine === turn && !stay) $('main').replaceChildren(h('div', { class: 'empty' }, h('p', {}, e.message), btn('Try again', () => draw())));
    else if (stay) toast(e.message);
  }
}

addEventListener('hashchange', () => { draw(); $('main').focus({ preventScroll: true }); });
// Pick up the other person's changes when the app comes back to the front.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.querySelector('dialog') && !$('main').contains(document.activeElement?.closest('input'))) draw(true); });

state.start = monday(new Date());
if (new Date().getDay() === 0 || new Date().getDay() === 6) state.start = add(state.start, 7); // at the weekend, plan the week ahead
({ user: state.user, users: state.users } = await api('GET', 'me').catch(() => ({ user: null, users: [] })));
drawTop();
draw();
