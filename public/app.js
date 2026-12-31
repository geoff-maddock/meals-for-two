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

// Android offers to add the site itself. Keep the offer for our own button. iPhones have no such offer.
let offer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; });

// The GitHub Pages version has no server, so the same app runs in the browser instead.
const hosted = 'hosted' in document.documentElement.dataset ? await import('./src/hosted.js').then((m) => m.start()) : null;

async function api(method, path, body) {
  if (hosted) {
    const { status, data } = await hosted.request(method, `/api/${path}`, body);
    if (status === 401 && state.user && path !== 'login') { state.user = null; drawTop(); }
    if (status >= 400) {
      if (data.error?.includes('Reload this page')) askToReload();
      throw new Error(data.error ?? 'Something went wrong. Try again.');
    }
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

// Opened from a home screen icon, there's no browser bar to reload with.
function askToReload() {
  if (document.querySelector('.reload')) return;
  document.querySelector('dialog[open]')?.close();
  sheet('The app has been updated', () => h('div', { class: 'reload sheet-form' }, h('p', {}, 'Reload to get the new version. Your saved meals are safe.'), btn('Reload', () => location.reload(), 'main')));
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

function weekHead(title, ...more) {
  const now = monday(new Date());
  const range = `${show(state.start, { month: 'short', day: 'numeric' })} – ${show(add(state.start, 6), { month: 'short', day: 'numeric' })}`;
  const go = (n) => () => { state.start = add(state.start, n); draw(); };
  return h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'weeknav' },
    btn('‹', go(-7), '', { 'aria-label': 'Previous week' }),
    btn(state.start === now ? `This week, ${range}` : range, () => { state.start = now; draw(); }, 'quiet num', { title: 'Go to this week' }),
    btn('›', go(7), '', { 'aria-label': 'Next week' }), more));
}

const facts = (r) => h('div', { class: 'facts num' }, r.minutes && h('span', {}, `${r.minutes} min`), h('span', {}, `Serves ${r.servings}`),
  r.nutrition && h('span', {}, `${r.nutritionFrom === 'estimate' ? 'about ' : ''}${r.nutrition.kcal} kcal`), r.nutrition && h('span', {}, `${r.nutrition.protein} g protein`));

// Photos load when they come into view. Each is fetched once and kept while the app is open.
const pictures = new Map();
function photo(r, big) {
  if (!r.photo) return null;
  const img = h('img', { class: big ? 'photo big' : 'photo', alt: `Photo of ${r.title}` });
  const load = async () => {
    if (!pictures.has(r.photo)) pictures.set(r.photo, api('GET', `photo/${r.photo}`).then(({ data }) => URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }))));
    try { img.src = await pictures.get(r.photo); } catch { pictures.delete(r.photo); img.remove(); }
  };
  const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); load(); } }, { rootMargin: '300px' });
  seen.observe(img);
  return img;
}

/** Shrinks a picture and saves it as a JPEG, which also drops the location phones store in photos. */
async function shrink(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('This browser can’t open that picture. Try a JPEG or PNG.'); }
  for (const [side, quality] of [[1200, .82], [1000, .7], [800, .6]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = h('canvas', { width: String(Math.round(bitmap.width * scale)), height: String(Math.round(bitmap.height * scale)) });
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length < 800_000) return data;
  }
  throw new Error('That picture is too large.');
}

function photoButtons(r, close) {
  const save = async (data) => { await api('PUT', `recipes/${r.id}/photo`, { data }); close(); await draw(true); openRecipe(r.id); };
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    if (!pick.files[0]) return;
    add.disabled = true; add.textContent = 'Saving the photo…';
    try { await save(await shrink(pick.files[0])); } catch (e) { toast(e.message); add.disabled = false; add.textContent = label; }
    pick.value = '';
  } });
  const label = r.photo ? 'Change photo' : 'Add a photo', add = btn(label, () => pick.click());
  return [pick, add, r.photo && btn('Remove photo', () => save(null).catch((e) => toast(e.message)), 'bad')];
}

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

// A home screen icon
const fromIcon = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const onAndroid = /Android/.test(navigator.userAgent), onApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const hinted = () => { try { return localStorage.getItem('phone-hint') === 'done'; } catch { return true; } };
const endHint = () => { try { localStorage.setItem('phone-hint', 'done'); } catch { /* private browsing */ } document.querySelector('.phone-hint')?.remove(); };

function addToPhone() {
  sheet('Add to your phone', (close) => {
    const steps = (...items) => h('ol', {}, items.map((i) => h('li', {}, i)));
    const iphone = [steps('Open this page in Safari and tap Share, the square with an arrow. If you don’t see it, tap ⋯ first.', 'Scroll down and tap Add to Home Screen.', 'Tap Add.'),
      h('p', { class: 'small soft' }, 'You may need to sign in once more the first time you open it from the icon. If you see “Open as Web App”, leave it on for a full screen, or turn it off to open in Safari.')];
    const android = [steps('Open this page in Chrome and tap ⋮ at the top right.', 'Tap Add to Home screen.', 'Tap Install or Create shortcut. Either one gives you the icon.')];
    const part = (title, body, open) => h('details', { open }, h('summary', {}, title), body);
    const now = offer && btn('Add it now', async () => { const mine = offer; offer = null; close(); await mine.prompt(); if ((await mine.userChoice).outcome === 'accepted') endHint(); }, 'main');
    return [h('p', {}, 'This puts an icon on your home screen that opens Meals for Two. There’s nothing to download from an app store.'), now && h('div', { class: 'row' }, now),
      part('iPhone or iPad', iphone, !onAndroid), part('Android', android, !onApple)];
  });
}
const phoneHint = () => state.user && !fromIcon && (onAndroid || onApple) && !hinted() && h('div', { class: 'phone-hint' }, h('span', {}, 'Want this on your home screen?'),
  h('div', { class: 'row' }, btn('Show me how', () => { endHint(); addToPhone(); }), btn('No thanks', endHint, 'quiet')));

// Week
async function drawWeek() {
  const { plan, eaten, busy } = await api('GET', `week?start=${state.start}`);
  const today = iso(new Date());
  const days = Array.from({ length: 7 }, (_, i) => add(state.start, i));
  const total = (user, rows) => {
    const own = rows.filter((e) => e.user === user.id && e.nutrition);
    return own.length ? Object.fromEntries(NUTRIENTS.map(([n]) => [n, own.reduce((s, e) => s + e.nutrition[n], 0)])) : null;
  };
  const line = (t) => `${t.kcal.toLocaleString()} kcal, ${t.protein} g protein, ${t.fiber} g fiber`;

  const mealCard = (p) => h('div', { class: 'meal', 'data-plan': p.id, onpointerdown: state.user && ((e) => { if (e.pointerType === 'mouse' && e.button === 0 && !e.target.closest('.foot, .stock, .grip')) startDrag(e, p); }) },
    state.user && h('button', { class: 'icon grip', 'aria-label': `Move ${p.title}`, title: 'Drag, or tap to choose a day', onpointerdown: (e) => { if (e.button === 0) startDrag(e, p); }, onclick: () => { if (!justDragged()) moveMeal(p); } }, '⠿'),
    recipe(p.recipeId) ? h('button', { class: 'title', onclick: () => { if (!justDragged()) openRecipe(p.recipeId); } }, p.title) : h('div', { class: 'title' }, p.title),
    p.servings === 0 && h('div', { class: 'small soft' }, 'Leftovers, nothing to buy'),
    p.ingredients?.length > 0 && stockButton(p),
    state.user && h('div', { class: 'foot' }, state.users.map((u, i) => {
      const row = eaten.find((e) => e.planId === p.id && e.user === u.id) ?? wholeMeal(u.id, p.date, p.slot), mine = u.id === state.user.id;
      const details = row && (row.kind === 'own' || row.kind === 'out');
      if (row) return h('button', { class: `who p${i + 1} ${row.kind === 'ate' ? 'on' : 'off'}`, disabled: !mine, title: mine ? (details ? 'Change' : 'Undo') : `Only ${u.name} can change this`, onclick: () => (details ? markAway(row.kind, { date: p.date, slot: p.slot, row }) : edit(() => api('DELETE', `eaten/${row.id}`))) }, said(u, row));
      return mine && [
        h('button', { class: `who p${i + 1}`, 'aria-label': `I ate ${p.title}`, onclick: () => edit(() => api('POST', 'eaten', { planId: p.id })) }, 'Ate'),
        h('button', { class: 'who', 'aria-label': `Skip ${p.title}`, onclick: () => edit(() => api('POST', 'eaten', { planId: p.id, kind: 'skipped' })) }, 'Skip'),
        // With several dishes, these are offered once for the whole meal.
        plan.filter((x) => x.date === p.date && x.slot === p.slot).length === 1 && awayChips(p.date, p.slot)];
    }),
    h('button', { class: 'icon x', 'aria-label': `Servings and options for ${p.title}`, onclick: () => planOptions(p) }, '⋯')));

  const did = (e) => ({ ate: ['ate', 'ate'], skipped: ['skipped', 'skipping'], own: ['fended', 'fending'], out: ['ate out', 'eating out'] }[e.kind][e.date > today ? 1 : 0]);
  const said = (u, e) => { const more = e.kind === 'ate' ? '' : awayDetails(e); return `${e.kind === 'ate' ? '✓ ' : ''}${u.name} ${did(e)}${more ? `: ${more}` : ''}`; };
  const awayChips = (d, slot) => [['own', 'Fend', 'Fend for myself'], ['out', 'Out', 'Eat out']].map(([kind, label, long]) => h('button', { class: 'who', title: long, 'aria-label': `${long} for ${slotName(slot)} on ${show(d, { weekday: 'long' })}`, onclick: () => markAway(kind, { date: d, slot }) }, label));
  const extra = (e) => {
    const mine = e.user === state.user?.id, name = state.users.find((u) => u.id === e.user)?.name ?? '';
    const title = e.kind === 'ate' ? e.title : { skipped: 'Skipped', own: 'Fend for myself', out: 'Eating out' }[e.kind] + (awayDetails(e) ? `: ${awayDetails(e)}` : '');
    return h('div', { class: 'meal' }, mine && (e.kind === 'own' || e.kind === 'out') ? h('button', { class: 'title', title: 'Change', onclick: () => markAway(e.kind, { date: e.date, slot: e.slot, row: e }) }, title) : h('div', { class: 'title' }, title), h('div', { class: 'foot small' },
      h('span', { class: `stem p${who({ id: e.user })}` }, `${name}${e.nutrition ? `, ${e.nutrition.kcal} kcal` : ''}`),
      mine && h('button', { class: 'icon x', 'aria-label': `Remove ${title}`, onclick: () => edit(() => api('DELETE', `eaten/${e.id}`)) }, '✕')));
  };
  const loose = (d, slot) => eaten.filter((e) => e.date === d && e.slot === slot && !plan.some((p) => p.id === e.planId));
  // Missing a whole meal shows on its dishes. With nothing planned it gets a card of its own.
  const wholeMeal = (user, d, slot) => loose(d, slot).find((e) => e.user === user && e.kind !== 'ate');

  const averages = state.users.map((u) => {
    const each = days.map((d) => total(u, eaten.filter((e) => e.date === d))).filter(Boolean);
    const unknown = eaten.some((e) => e.user === u.id && e.kind !== 'skipped' && !e.nutrition);
    return each.length ? [u, Object.fromEntries(NUTRIENTS.map(([n]) => [n, Math.round(each.reduce((s, t) => s + t[n], 0) / each.length)])), each.length, unknown] : null;
  }).filter(Boolean);

  return [weekHead('The week', h('div', { class: 'also' }, h('a', { class: 'btn', href: '#calendar' }, 'Calendar'), h('a', { class: 'btn', href: '#nutrition' }, 'Nutrition'))),
    phoneHint(),
    !plan.length && h('div', { class: 'empty' }, h('h2', {}, 'Nothing planned yet'), h('p', {}, 'Start from this week’s ideas, or add meals to the days below.'), h('a', { class: 'btn main', href: '#ideas' }, 'See ideas')),
    averages.length > 0 && h('p', { class: 'totals averages' }, averages.map(([u, t, n, unknown]) => h('span', { class: `stem p${who(u)}` }, `${u.name}, daily average over ${n} day${n > 1 ? 's' : ''}: ${line(t)}${unknown ? ', not counting meals without calories' : ''}`))),
    h('div', { class: 'jump', role: 'group', 'aria-label': 'Jump to a day' }, days.map((d) => h('button', { class: d === today ? 'now' : '', 'aria-label': `Go to ${show(d, { weekday: 'long' })}`, onclick: () => $(`day-${d}`).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) },
      show(d, { weekday: 'short' }), h('b', { class: 'num' }, Number(d.slice(8)))))),
    h('div', {}, days.map((d) => h('div', { id: `day-${d}`, class: `day ${d === today ? 'today' : ''}` },
      h('button', { class: 'date', 'aria-label': `Add a meal or plans on ${show(d, { weekday: 'long', month: 'long', day: 'numeric' })}`, onclick: () => openDay(d) }, h('b', {}, show(d, { weekday: 'long' })), h('span', { class: 'soft num' }, show(d, { month: 'short', day: 'numeric' })), h('span', { class: 'plus', 'aria-hidden': 'true' }, '+')),
      h('div', { class: 'slots' }, SLOTS.map(([slot, label]) => {
        const planned = plan.filter((p) => p.date === d && p.slot === slot), others = loose(d, slot).filter((e) => e.kind === 'ate' || !planned.length), away = busy.filter((b) => b.first <= d && b.last >= d && b.slots.includes(slot));
        const mine = state.user && planned.length > 1 && !wholeMeal(state.user.id, d, slot) && !planned.some((p) => eaten.some((e) => e.planId === p.id && e.user === state.user.id));
        if (slot === 'snack' && !planned.length && !others.length && !(away.length && away.some((b) => b.slots.length === 1))) return null;
        return h('div', { class: 'slot', 'data-date': d, 'data-slot': slot }, h('div', { class: 'label' }, label), away.map(busyCard), planned.map(mealCard), others.map(extra),
          mine && h('div', { class: 'row whole' }, h('span', { class: 'small soft' }, `All of ${label.toLowerCase()}:`), h('button', { class: 'who', onclick: () => edit(() => api('POST', 'eaten/all', { planIds: planned.map((p) => p.id), kind: 'ate' })) }, 'Ate'), h('button', { class: 'who', onclick: () => edit(() => api('POST', 'eaten/away', { date: d, slots: [slot], kind: 'skipped' })) }, 'Skip'), awayChips(d, slot)),
          !planned.length && !others.length && (state.user ? h('button', { class: 'add', 'aria-label': `Add ${label.toLowerCase()} on ${show(d, { weekday: 'long' })}`, onclick: () => pickMeal(d, slot) }, '+ Add') : h('span', { class: 'soft small' }, 'Open')));
      })),
      state.user && h('div', { class: 'totals' }, state.users.map((u) => { const t = total(u, eaten.filter((e) => e.date === d)); return t && h('span', { class: `stem p${who(u)} num` }, line(t)); }),
        h('button', { class: 'btn quiet small', onclick: () => pickMeal(d, 'dinner') }, 'Add another meal or snack'),
        h('button', { class: 'btn quiet small', 'aria-label': `Skip, fend or eat out on ${show(d, { weekday: 'long' })}`, onclick: () => openDay(d) }, 'Skip, fend or eat out'))))),
    state.user && h('details', { ontoggle: async (e) => {
      if (!e.target.open || e.target.children.length > 1) return;
      const { activity } = await api('GET', 'activity');
      e.target.append(activity.length ? h('ul', { class: 'list' }, activity.map((a) => h('li', {}, h('span', { class: 'what' }, h('span', { class: `stem p${who({ id: a.user })}` }), h('span', { class: 'txt' }, `${state.users.find((u) => u.id === a.user)?.name ?? 'Someone'} ${a.text.replace(/\d{4}-\d\d-\d\d/, (s) => show(s, { weekday: 'short', month: 'short', day: 'numeric' }))}`, h('small', {}, new Date(a.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))))))) : h('p', { class: 'soft' }, 'Nothing yet.'));
    } }, h('summary', {}, 'Recent changes')),
    !fromIcon && btn('Add to your phone', addToPhone, 'quiet')];
}

// Moving meals. The handle works with a finger or a mouse, and with a mouse the whole card can be dragged.
let droppedAt = 0;
const justDragged = () => performance.now() - droppedAt < 300;
function startDrag(start, p) {
  const card = start.target.closest('.meal'), box = card.getBoundingClientRect();
  let ghost = null, over = null, x = start.clientX, y = start.clientY, frame = 0;
  const aim = () => {
    ghost.style.translate = `${x - start.clientX}px ${y - start.clientY}px`;
    const slot = document.elementFromPoint(x, y)?.closest('.slot[data-date]') ?? null;
    if (slot !== over) { over?.classList.remove('over'); slot?.classList.add('over'); over = slot; }
  };
  const scroll = () => { // keep going when the finger nears the top or bottom of the screen
    const edge = 90, bottom = innerHeight - 76, by = y < edge ? (y - edge) / 6 : y > bottom - edge ? (y - bottom + edge) / 6 : 0;
    if (by) { scrollBy(0, by); aim(); }
    frame = requestAnimationFrame(scroll);
  };
  const move = (e) => {
    if (e.pointerId !== start.pointerId) return;
    x = e.clientX; y = e.clientY;
    if (!ghost) {
      if (Math.hypot(x - start.clientX, y - start.clientY) < 7) return;
      ghost = card.cloneNode(true);
      ghost.classList.add('ghost');
      Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` });
      document.body.append(ghost);
      card.classList.add('lifted');
      document.body.classList.add('dragging');
      frame = requestAnimationFrame(scroll);
    }
    aim();
  };
  const stop = (e) => {
    if (e.type === 'keydown' ? e.key !== 'Escape' : e.pointerId !== start.pointerId) return;
    for (const [type, run] of listeners) removeEventListener(type, run);
    cancelAnimationFrame(frame);
    if (!ghost) return;
    droppedAt = performance.now();
    ghost.remove(); card.classList.remove('lifted'); document.body.classList.remove('dragging'); over?.classList.remove('over');
    if (e.type === 'pointerup' && over && (over.dataset.date !== p.date || over.dataset.slot !== p.slot)) {
      over.append(card); // show it there at once; a failed save puts it back
      saveMove(p, over.dataset.date, over.dataset.slot);
    }
  };
  const listeners = [['pointermove', move], ['pointerup', stop], ['pointercancel', stop], ['keydown', stop]];
  for (const [type, run] of listeners) addEventListener(type, run);
}
const slotName = (slot) => SLOTS.find(([v]) => v === slot)[1].toLowerCase();
const saveMove = (p, date, slot) => edit(() => api('PATCH', `plan/${p.id}`, { date, slot }), `Moved to ${show(date, { weekday: 'long' })} ${slotName(slot)}`);

const dayChoice = (first, days, value) => {
  const el = h('select', {}, Array.from({ length: days }, (_, i) => add(first, i)).map((d) => h('option', { value: d }, show(d, { weekday: 'long', month: 'short', day: 'numeric' }))));
  el.value = value;
  return el;
};
const mealChoice = (value) => { const el = h('select', {}, SLOTS.map(([v, l]) => h('option', { value: v }, l))); el.value = value; return el; };

function moveMeal(p) {
  sheet(`Move ${p.title}`, (close) => {
    const when = dayChoice(add(monday(day(p.date)), -7), 35, p.date), meal = mealChoice(p.slot);
    return form(async () => { close(); await saveMove(p, when.value, meal.value); }, h('div', { class: 'grid2' }, field('Day', when), field('Meal', meal)), h('button', { type: 'submit', class: 'btn main' }, 'Move it'));
  });
}

// Reservations, trips and other plans
const KINDS = [['out', 'Eating out'], ['away', 'Away'], ['other', 'Other plans']];
const names = (ids) => (ids.length === state.users.length ? 'Both of you' : state.users.filter((u) => ids.includes(u.id)).map((u) => u.name).join(', '));
const stems = (ids) => state.users.filter((u) => ids.includes(u.id)).map((u) => h('span', { class: `stem p${who(u)}`, 'aria-hidden': 'true' }));
const span = (b) => (b.first === b.last ? show(b.first, { weekday: 'short', month: 'short', day: 'numeric' }) : `${show(b.first, { month: 'short', day: 'numeric' })} to ${show(b.last, { month: 'short', day: 'numeric' })}`);
const mealsOf = (b) => (b.slots.length === SLOTS.length ? 'all day' : b.slots.map(slotName).join(', '));
const busyCard = (b) => h('button', { class: 'busy', onclick: () => editBusy(b) }, h('b', {}, b.title), h('span', { class: 'small' }, stems(b.who), names(b.who)));

function editBusy(b) {
  sheet(b.id ? b.title : 'Add plans', (close) => {
    const kind = h('select', { onchange: () => { if (!b.id) for (const [v, , c] of slots) c.checked = kind.value === 'out' ? v === 'dinner' : true; } }, KINDS.map(([v, l]) => h('option', { value: v }, l)));
    kind.value = b.kind ?? 'out';
    const title = h('input', { value: b.id ? b.title : '', placeholder: 'Dinner reservation at 7, visiting family…', maxlength: 200 });
    const first = h('input', { type: 'date', value: b.first, required: true, onchange: () => { if (last.value < first.value) last.value = first.value; } }), last = h('input', { type: 'date', value: b.last ?? b.first, required: true });
    const slots = SLOTS.map(([v, l]) => [v, l, h('input', { type: 'checkbox', checked: b.slots ? b.slots.includes(v) : v === 'dinner' })]);
    const people = state.users.map((u) => [u.id, u.name, h('input', { type: 'checkbox', checked: b.who ? b.who.includes(u.id) : true })]);
    const ticked = (list) => list.filter(([, , c]) => c.checked).map(([v]) => v), boxes = (list) => h('div', { class: 'chips' }, list.map(([, l, c]) => h('label', {}, c, l)));
    return form(async () => {
      const body = { kind: kind.value, title: title.value, first: first.value, last: last.value, slots: ticked(slots), who: ticked(people) };
      await (b.id ? api('PUT', `busy/${b.id}`, body) : api('POST', 'busy', body));
      close(); toast('Saved'); await draw(true);
    }, h('div', { class: 'grid2' }, field('Kind', kind), field('What', title, 'optional')), h('div', { class: 'grid2 dates' }, field('First day', first), field('Last day', last)),
    h('h3', {}, 'Which meals'), boxes(slots), h('h3', {}, 'Who'), boxes(people),
    h('p', { class: 'small soft' }, 'If it covers both of you, those meals come off the shopping list.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, 'Save'), b.id && btn('Remove', () => { close(); edit(() => api('DELETE', `busy/${b.id}`), 'Removed'); }, 'bad')));
  });
}

/** Everything on one date, with ways to add to it. */
async function openDay(d) {
  if (!state.user) return signIn();
  let found, eaten;
  try { [found, { eaten }] = await Promise.all([api('GET', `calendar?from=${d}&to=${d}`), api('GET', `week?start=${monday(day(d))}`)]); } catch (e) { return toast(e.message); }
  const own = eaten.filter((e) => e.date === d && e.user === state.user.id);
  const { plan } = found, busy = found.busy.filter((b) => b.first <= d);
  const open = [MEALS[2], MEALS[1], MEALS[0]].find(([s]) => !plan.some((p) => p.slot === s) && !busy.some((b) => b.slots.includes(s)))?.[0] ?? 'snack';
  sheet(show(d, { weekday: 'long', month: 'long', day: 'numeric' }), (close) => [
    busy.map(busyCard).map((c) => { c.addEventListener('click', close); return c; }),
    plan.length > 0 && h('ul', { class: 'list' }, SLOTS.flatMap(([slot, label]) => plan.filter((p) => p.slot === slot).map((p) => h('li', {}, h('span', { class: 'what' }, h('span', { class: 'txt' }, p.title, h('small', {}, label))), h('button', { class: 'btn quiet small', 'aria-label': `Move ${p.title}`, onclick: () => { close(); moveMeal(p); } }, 'Move'))))),
    !plan.length && !busy.length && h('p', { class: 'soft' }, 'Nothing planned yet.'),
    h('div', {}, h('h3', {}, 'Not eating what’s planned?'), h('p', { class: 'small soft' }, 'Mark the whole day, or just some meals.')),
    h('div', { class: 'row' }, AWAY.map(([kind, label]) => btn(label, () => { close(); markAway(kind, { date: d, own }); }))),
    h('div', { class: 'row' }, btn('Add a meal', () => { close(); pickMeal(d, open); }, 'main'), btn('Add other plans', () => { close(); editBusy({ first: d }); }),
      current() === 'calendar' && btn('Open this week', () => { close(); state.start = monday(day(d)); location.hash = 'week'; }, 'quiet'))]);
}

async function drawCalendar() {
  const now = iso(new Date());
  state.month ??= `${state.start.slice(0, 7)}-01`;
  const first = monday(day(state.month)), next = day(state.month), last = iso(new Date(next.getFullYear(), next.getMonth() + 1, 0));
  const days = Array.from({ length: 42 }, (_, i) => add(first, i)).filter((d, i) => i < 35 || add(first, 35) <= last);
  const { plan, busy } = await api('GET', `calendar?from=${days[0]}&to=${days.at(-1)}`);
  const go = (n) => () => { const d = day(state.month); state.month = iso(new Date(d.getFullYear(), d.getMonth() + n, 1)); draw(true); };
  const ahead = busy.filter((b) => b.last >= (state.month > now ? state.month : now)).slice(0, 20);
  return [h('div', { class: 'head' }, h('h1', {}, show(state.month, { month: 'long', year: 'numeric' })), h('div', { class: 'weeknav' }, btn('‹', go(-1), '', { 'aria-label': 'Previous month' }), btn('Today', () => { state.month = `${now.slice(0, 7)}-01`; draw(true); }, 'quiet'), btn('›', go(1), '', { 'aria-label': 'Next month' }), h('a', { class: 'btn', href: '#week' }, 'Week'))),
    h('div', { class: 'month' }, days.slice(0, 7).map((d) => h('div', { class: 'dow', 'aria-hidden': 'true' }, show(d, { weekday: 'short' }))), days.map((d) => {
      const meals = plan.filter((p) => p.date === d), plans = busy.filter((b) => b.first <= d && b.last >= d), dinner = meals.filter((p) => p.slot === 'dinner');
      return h('button', { class: `cell ${d.slice(0, 7) === state.month.slice(0, 7) ? '' : 'faded'} ${d === now ? 'now' : ''}`, onclick: () => openDay(d),
        'aria-label': [show(d, { weekday: 'long', month: 'long', day: 'numeric' }), ...plans.map((b) => `${b.title}, ${names(b.who)}`), meals.length ? `${meals.length} planned` : 'nothing planned'].join('. ') },
      h('span', { class: 'n num' }, Number(d.slice(8))), plans.map((b) => h('span', { class: `mark ${b.who.length === state.users.length ? 'both' : `p${who({ id: b.who[0] })}`}` }, h('span', {}, b.title))),
      dinner.slice(0, 2).map((p) => h('span', { class: 'dish' }, p.title)), meals.length > 0 && h('span', { class: 'dots' }, MEALS.map(([s]) => h('i', { class: meals.some((p) => p.slot === s) ? 'on' : '' }))));
    })),
    state.user && h('section', {}, h('h2', {}, 'Coming up'), ahead.length ? h('ul', { class: 'list' }, ahead.map((b) => h('li', {}, h('span', { class: 'what' }, h('span', { class: 'txt' }, b.title, h('small', {}, `${span(b)}, ${mealsOf(b)}. ${names(b.who)}`))), btn('Edit', () => editBusy(b), 'quiet small', { 'aria-label': `Edit ${b.title}` })))) : h('p', { class: 'soft' }, 'No reservations, trips or other plans yet. Tap a date to add one.')),
    !state.user && h('p', { class: 'soft' }, 'Sign in to see and add plans.')];
}

// Each person's week of nutrition, from what they marked plus the rest of the plan
const one = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const NEEDS = { protein: ['Protein', (n) => `${one(n)} g`], fiber: ['Fiber', (n) => `${one(n)} g`], produce: ['Fruit and vegetables', (n) => `${one(n)} portion${n === 1 ? '' : 's'}`], fish: ['Fish', (n) => `${n} meal${n === 1 ? '' : 's'}`] };

function editGoals(goals) {
  sheet('Your daily goals', (close) => {
    const protein = h('input', { type: 'number', min: 10, max: 400, required: true, value: goals.protein, inputmode: 'numeric' }), fiber = h('input', { type: 'number', min: 5, max: 100, required: true, value: goals.fiber, inputmode: 'numeric' });
    return form(async () => { await api('PUT', 'goals', { protein: protein.value, fiber: fiber.value }); close(); toast('Saved'); await draw(true); },
      h('div', { class: 'grid2' }, field('Protein (g)', protein), field('Fiber (g)', fiber)),
      h('p', { class: 'small soft' }, 'Current US guidelines suggest 1.2 to 1.6 g of protein a day per kilogram you weigh, which is about 0.5 to 0.7 g per pound. The usual fiber goal is 28 g.'),
      h('button', { type: 'submit', class: 'btn main' }, 'Save'));
  });
}

async function drawNutrition() {
  const back = h('a', { class: 'btn', href: '#week' }, 'Week');
  if (!state.user) return [weekHead('Nutrition', back), h('p', { class: 'soft' }, 'Sign in to see your nutrition.')];
  const { people, enough } = await api('GET', `nutrition?start=${state.start}`);
  const meter = (label, value, goal, text) => h('li', {}, h('span', {}, label), h('b', { class: 'num' }, value === null ? '–' : text(value)), goal && h('span', { class: 'small soft num' }, `goal ${text(goal)}`),
    goal && value !== null && h('progress', { max: goal, value: Math.min(value, goal), 'aria-label': `${label}, ${text(value)} of ${text(goal)}` }));
  const addOn = (need, a, mine) => h('li', {}, h('span', { class: 'what' }, h('span', { class: 'txt' }, a.label, h('small', {}, `adds about ${NEEDS[need][1](a.amount)}`))),
    a.status === 'home' ? h('span', { class: 'small soft' }, 'You have this') : a.status === 'list' ? h('span', { class: 'small soft' }, 'On your list')
      : mine && btn('Add to list', () => edit(() => api('POST', 'shopping', { name: a.name }), 'On the shopping list'), 'quiet small', { 'aria-label': `Add ${a.name} to the shopping list` }));
  const tip = (t, mine) => h('div', { class: 'tip' }, h('h3', {}, t.need === 'fish' ? 'Not much fish this week' : `${NEEDS[t.need][0]} ${t.need === 'produce' ? 'are' : 'is'} low`),
    h('p', {}, t.need === 'fish' ? `${t.average ? 'One meal' : 'No meals'} with fish, and the goal is two.` : `About ${NEEDS[t.need][1](t.short)} a day short. ${show(t.lowest.date, { weekday: 'long' })} is lowest, at ${NEEDS[t.need][1](t.lowest.amount)}.`),
    t.add.length > 0 && h('ul', { class: 'list' }, t.add.map((a) => addOn(t.need, a, mine))),
    t.recipe && h('p', { class: 'row' }, h('span', {}, `${t.add.length ? 'Or cook' : 'Try'} `, h('a', { class: 'link', href: '#nutrition', onclick: (e) => { e.preventDefault(); openRecipe(t.recipe.id); } }, t.recipe.title), t.need === 'fish' ? '.' : `, with ${NEEDS[t.need][1](t.recipe.amount)} a serving.`), btn('Plan it', () => pickMeal(null, 'dinner', t.recipe.id), 'small')));
  const order = [...people].sort((a, b) => (b.user === state.user.id) - (a.user === state.user.id));
  return [weekHead('Nutrition', back),
    h('p', { class: 'soft' }, 'This counts what each of you marked, and assumes you’ll eat one serving of everything else on the plan. The numbers are estimates.'),
    h('div', { class: 'people' }, order.map((p) => {
      const u = state.users.find((x) => x.id === p.user), mine = p.user === state.user.id, { average: a, goals: g } = p;
      return h('section', {}, h('div', { class: 'row between' }, h('h2', {}, h('span', { class: `stem p${who(u)}` }, u.name)), mine && btn('Change goals', () => editGoals(g), 'quiet small')),
        h('ul', { class: 'meters' }, meter('Calories', a.kcal, null, (n) => n.toLocaleString()), meter('Protein', a.protein, g.protein, NEEDS.protein[1]), meter('Fiber', a.fiber, g.fiber, NEEDS.fiber[1]), meter('Fruit and vegetables', a.produce, g.produce, NEEDS.produce[1]), meter('Fish this week', p.fish, g.fish, NEEDS.fish[1])),
        h('p', { class: 'small soft' }, p.counted ? `Daily average over ${p.counted} full day${p.counted > 1 ? 's' : ''}.${p.detailed < p.counted ? ' Fiber, fruit and vegetables leave out days with meals typed in by hand.' : ''}` : 'No full days yet. A day counts once breakfast, lunch and dinner are planned or marked.'),
        mine && !g.own && h('p', { class: 'small soft' }, 'The protein goal is a general minimum. Set your own to match your weight.'),
        p.tips.map((t) => tip(t, mine)),
        !p.tips.length && p.counted > 0 && h('p', { class: 'tip good' }, p.detailed >= enough ? 'Nothing looks low this week.' : `Tips appear once ${enough} full days are planned or marked.`),
        h('details', {}, h('summary', {}, 'Day by day'), h('table', {}, h('thead', {}, h('tr', {}, ['Day', 'kcal', 'Protein', 'Fiber', 'Fruit, veg'].map((x) => h('th', { scope: 'col' }, x)))),
          h('tbody', {}, p.days.map((d) => h('tr', { class: d.full ? '' : 'part' }, h('th', { scope: 'row' }, show(d.date, { weekday: 'short' }), !d.full && h('small', {}, ' partial')), [d.kcal.toLocaleString(), `${d.protein} g`, `${d.fiber} g`, one(d.produce)].map((x) => h('td', { class: 'num' }, x))))))));
    }))];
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

// Skipping, fending for yourself and eating out
const AWAY = [['skipped', 'Skip'], ['own', 'Fend for myself'], ['out', 'Eat out']];
const awayDetails = (e) => [e.kind === 'out' && e.title !== 'Ate out' && e.title, e.food].filter(Boolean).join(', ');

/** For one meal (`slot`), or for a day where the meals are ticked. `row` is an earlier answer to change. */
function markAway(kind, { date, slot, row, own = [] }) {
  const when = show(date, { weekday: 'long' });
  sheet(`${AWAY.find(([k]) => k === kind)[1]}, ${slot ? `${when} ${slotName(slot)}` : when}`, (close) => {
    const other = state.users.find((u) => u.id !== state.user.id), both = h('input', { type: 'checkbox' });
    const place = h('input', { placeholder: 'Thai place, friend’s house…', maxlength: 200, value: row && row.title !== 'Ate out' ? row.title : '' });
    const food = h('input', { placeholder: 'Pad see ew, leftovers…', maxlength: 300, value: row?.food ?? '' });
    const amount = (n, max) => h('input', { type: 'number', min: 0, max, inputmode: 'numeric', value: row?.nutrition?.[n] || '' }), kcal = amount('kcal', 10000), protein = amount('protein', 1000);
    // Start with breakfast, lunch and dinner, minus anything already answered.
    const ticks = SLOTS.map(([v, l]) => [v, l, h('input', { type: 'checkbox', checked: v !== 'snack' && !own.some((e) => e.slot === v), onchange: () => fit() })]);
    const chosen = () => (slot ? [slot] : ticks.filter(([, , c]) => c.checked).map(([v]) => v));
    const eaten = h('div', { class: 'sheet-form' }, field('What you ate', food, 'optional, add it any time'), h('div', { class: 'grid2' }, field('Calories', kcal, 'if known'), field('Protein (g)', protein, 'if known')));
    const later = h('p', { class: 'small soft' }, 'To add what you ate, save this, then tap each meal on the week.');
    const fit = () => { eaten.hidden = kind === 'skipped' || chosen().length > 1; later.hidden = kind === 'skipped' || !eaten.hidden; };
    fit();
    return form(async () => {
      const own = !eaten.hidden;
      await api('POST', 'eaten/away', { date, slots: chosen(), kind, both: both.checked, title: kind === 'out' ? place.value : '', food: own ? food.value : '',
        nutrition: own && (kcal.value || protein.value) ? { ...row?.nutrition, kcal: kcal.value || 0, protein: protein.value || 0 } : null });
      close(); toast('Saved'); await draw(true);
    }, !slot && h('div', { class: 'chips' }, ticks.map(([, l, c]) => h('label', {}, c, l))),
    kind === 'out' && field('Where', place, 'optional'), eaten, later,
    other && !row && h('div', { class: 'chips' }, h('label', {}, both, `${other.name} too`)),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, 'Save'), row && btn('Undo', () => { close(); edit(() => api('DELETE', `eaten/${row.id}`)); }, 'bad')));
  });
}

function planOptions(p) {
  sheet(p.title, (close) => {
    const servings = h('input', { type: 'number', min: 0, max: 50, step: .5, value: p.servings, inputmode: 'decimal' });
    return form(async () => { await api('PATCH', `plan/${p.id}`, { servings: servings.value }); close(); await draw(true); },
      field('Servings to cook', servings, 'The shopping list follows this. Use 0 for leftovers.'),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, 'Save'),
        btn('Take off the plan', () => { close(); edit(() => api('DELETE', `plan/${p.id}`), 'Taken off the plan'); }, 'bad')));
  });
}

function pickMeal(date, slot, fixed) {
  if (!state.user) return signIn();
  const chosen = fixed && recipe(fixed);
  sheet(chosen ? `Plan ${chosen.title}` : 'Add a meal', (close) => {
    const first = date ? monday(day(date)) : state.start, when = dayChoice(first, 28, date ?? first), meal = mealChoice(slot);
    const top = h('div', { class: 'grid2' }, field('Day', when), field('Meal', meal));
    const plan = async (body) => {
      const { id } = await api('POST', 'plan', { date: when.value, slot: meal.value, ...body });
      close();
      const made = body.recipeId && (await api('GET', `week?start=${monday(day(when.value))}`)).plan.find((p) => p.id === id);
      if (made?.ingredients?.length) ingredientCheck(made, true); else toast('Added to the week');
      await draw(true);
    };
    if (chosen) {
      const servings = h('input', { type: 'number', min: 0, max: 50, step: .5, value: chosen.servings, inputmode: 'decimal' });
      top.append(field('Servings', servings, '0 for leftovers'));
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
    const notHome = h('div', { class: 'row' }, AWAY.map(([kind, label]) => btn(label, async () => {
      if (kind !== 'skipped') { close(); return markAway(kind, { date: when.value, slot: meal.value }); }
      try { await api('POST', 'eaten/away', { date: when.value, slots: [meal.value], kind }); close(); await draw(true); } catch (e) { toast(e.message); }
    })));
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
      return h('article', { class: 'card' }, photo(r), h('button', { class: 'title', onclick: () => openRecipe(r.id) }, r.title), h('p', { class: 'why' }, `${reasons.join('. ')}.`), facts(r),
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
    grid.replaceChildren(...rows.map((r) => h('article', { class: 'card' }, photo(r), h('button', { class: 'title', onclick: () => openRecipe(r.id) }, r.title), facts(r), mode() && history(r), h('div', { class: 'foot' }, hearts(r)))),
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
  sheet(r.title, (close) => [photo(r, true), facts(r), h('div', { class: 'row' }, hearts(r).flat().filter(Boolean).map((b) => { b.addEventListener('click', close); return b; })),
    r.nutrition && h('div', {}, h('div', { class: 'nut' }, NUTRIENTS.map(([n, l]) => h('div', {}, h('b', {}, r.nutrition[n]), l))), h('p', { class: 'small soft' }, r.nutritionFrom === 'estimate' ? 'Per serving, estimated from the ingredients.' : 'Per serving, as entered or given by the source.')),
    h('h3', {}, 'Ingredients'), h('ul', { class: 'plain' }, r.ingredients.map((i) => h('li', {}, i))),
    r.steps.length > 0 && [h('h3', {}, 'Method'), h('ol', {}, r.steps.map((s) => h('li', {}, s)))], r.stepsHidden && h('p', { class: 'soft' }, 'The method is on the original site.'),
    r.notes && [h('h3', {}, 'Notes'), h('p', {}, r.notes)], r.sourceUrl && h('p', {}, h('a', { href: r.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Original recipe')),
    h('div', { class: 'row' }, btn('Add to week', () => { close(); pickMeal(null, r.slots[0], r.id); }, 'main'), state.user && btn('Edit', () => { close(); editRecipe(r); }), state.user && photoButtons(r, close))].flat(9));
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

const VIEWS = { week: drawWeek, calendar: drawCalendar, nutrition: drawNutrition, ideas: drawIdeas, recipes: drawRecipes, shopping: drawShopping, pantry: drawPantry };
const current = () => (VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'week');
let turn = 0;
async function draw(stay) {
  const mine = ++turn, tab = current();
  $('tabs').replaceChildren(...TABS.map(([id, label]) => h('a', { href: `#${id}`, 'aria-current': id === (TABS.some(([t]) => t === tab) ? tab : 'week') ? 'page' : null }, label)));
  try {
    state.recipes = (await api('GET', 'recipes')).recipes;
    const view = await VIEWS[tab]();
    if (mine !== turn) return; // a newer screen has already been asked for
    const y = scrollY, focused = document.activeElement?.closest?.('main') && document.activeElement.getAttribute('aria-label');
    if (hosted && !state.user) view.unshift(h('p', { class: 'lead guest' }, 'These are the starter recipes. Sign in to see your own week, pantry and shopping list.'));
    $('main').replaceChildren(...view.flat(9).filter((v) => v instanceof Node));
    document.title = `${TABS.find(([id]) => id === tab)?.[1] ?? { calendar: 'Calendar', nutrition: 'Nutrition' }[tab]} · Meals for Two`;
    scrollTo(0, stay ? y : 0);
    if (stay && focused) [...$('main').querySelectorAll('[aria-label]')].find((e) => e.getAttribute('aria-label') === focused)?.focus({ preventScroll: true });
  } catch (e) {
    if (mine === turn && !stay) $('main').replaceChildren(h('div', { class: 'empty' }, h('p', {}, e.message), btn('Try again', () => draw())));
    else if (stay) toast(e.message);
  }
}

addEventListener('hashchange', () => { draw(); $('main').focus({ preventScroll: true }); });
// Pick up the other person's changes when the app comes back to the front.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.querySelector('dialog, .ghost') && !$('main').contains(document.activeElement?.closest('input'))) draw(true); });

state.start = monday(new Date());
if (new Date().getDay() === 0 || new Date().getDay() === 6) state.start = add(state.start, 7); // at the weekend, plan the week ahead
({ user: state.user, users: state.users } = await api('GET', 'me').catch(() => ({ user: null, users: [] })));
drawTop();
draw();
