// Runs the app inside the browser for GitHub Pages. The household's data is one JSON file in a private GitHub repository.
import { createApp } from './app.js';
import { openKey } from './locked-key.js';
import { SCHEMA } from './schema.js';
import { dump, restore, VERSION } from './snapshot.js';

const FILE = 'meals.json';
const FRESH = 15_000; // how long to trust the copy in hand before asking GitHub again
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const encode = (text) => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
const decode = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

/** sql.js behind the same three calls as src/db.js. */
export function sqlDb(SQL) {
  const db = new SQL.Database();
  db.exec(SCHEMA);
  const all = async (sql, ...args) => {
    const s = db.prepare(sql), rows = [];
    try { s.bind(args); while (s.step()) rows.push(s.getAsObject()); } finally { s.free(); }
    return rows;
  };
  return {
    all, get: async (...a) => (await all(...a))[0] ?? null, close: () => db.close(),
    run: async (sql, ...args) => { db.run(sql, args); return { changes: db.getRowsModified(), id: db.exec('SELECT last_insert_rowid()')[0].values[0][0] }; },
  };
}

export function createHosted({ SQL, keys, storage, fetch, pause = wait, now = () => new Date() }) {
  let me = null, base = null, app = null, db = null, synced = 0;
  try { me = JSON.parse(storage.getItem('meals-for-two')); } catch { /* signed out */ }
  if (me?.repo !== keys?.repo) me = null;

  async function github(method, path, body, cache = 'no-store') {
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${keys.repo}/${path}`, { method, cache, body: body && JSON.stringify(body), headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${me.token}` } });
    } catch { throw new Error('Can’t reach GitHub. Check your connection.'); }
    if (res.status === 401) { forget(); throw new Error('The key for saving has expired. Make a new one and run “npm run online” again.'); }
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }
  // Photos are separate files. A name always means the same picture, so the browser can keep its copy.
  const photos = {
    async get(name) { const { status, data } = await github('GET', `contents/photos/${name}.jpg`, null, 'force-cache'); return status === 200 ? data.content.replace(/\s/g, '') : null; },
    async put(name, content) {
      for (let turn = 0; turn < 5; turn++) {
        const { status } = await github('PUT', `contents/photos/${name}.jpg`, { message: 'Add a photo', content });
        if (status === 201 || status === 422) return; // 422: it's already there
        if (status !== 409) break;
        await pause(400 * (turn + 1));
      }
      throw new Error('Couldn’t save the photo. Try again.');
    },
    async remove(name) {
      const { status, data } = await github('GET', `contents/photos/${name}.jpg`);
      if (status === 200) await github('DELETE', `contents/photos/${name}.jpg`, { message: 'Remove a photo', sha: data.sha });
    },
  };
  const forget = () => { me = null; base = null; app = null; storage.removeItem('meals-for-two'); };

  async function build() {
    db?.close();
    db = sqlDb(SQL);
    if (base) await restore(db, base.data.tables);
    app = await createApp({ db, now, photos, config: { users: base?.data.people ?? [] }, readRecipe: async (url) => {
      const found = await (reads.get(url) ?? Promise.reject(new Error('It wasn’t read in time')));
      if (found.error) throw new Error(found.error);
      return found.draft;
    } });
  }
  async function sync(force) {
    if (!me) { if (!app) await build(); return; }
    if (app && base && !force && Date.now() - synced < FRESH) return;
    const { status, data } = await github('GET', `contents/${FILE}`);
    if (status !== 200) throw new Error('Couldn’t load your meals from GitHub. Try again in a minute.');
    synced = Date.now();
    if (base?.sha === data.sha && app) return;
    // GitHub leaves the content out of this answer once the file passes 1 MB.
    const content = data.content || (await github('GET', `git/blobs/${data.sha}`)).data.content;
    const latest = JSON.parse(decode(content));
    if (latest.version > VERSION) throw new Error('The app has been updated. Reload this page.');
    base = { sha: data.sha, data: latest };
    await build();
  }

  const call = async (method, path, body) => {
    const res = await app(new Request(`http://app${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }), { as: me?.user ?? null });
    return { status: res.status, data: await res.json() };
  };

  async function change(method, path, body) {
    for (let turn = 0; turn < 5; turn++) {
      const before = await dump(db, base.data.people), result = await call(method, path, body), after = await dump(db, base.data.people);
      if (before === after) return result;
      if (result.status >= 400) { await build(); return result; }
      let saved;
      try {
        saved = await github('PUT', `contents/${FILE}`, { message: `Update from ${base.data.people.find((p) => p.id === me.user)?.name ?? 'the app'}`, content: encode(after), sha: base.sha });
      } catch (e) { base = null; app = null; throw e; } // it may or may not have been saved, so load it again before the next step
      if (saved.status === 200) { base = { sha: saved.data.content.sha, data: JSON.parse(after) }; synced = Date.now(); return result; }
      if (saved.status !== 409) { await build(); throw new Error('GitHub didn’t accept that change. Try again in a minute.'); }
      await pause(200 * (turn + 1) + Math.random() * 300); // the other person saved first: take theirs, then make this change on top
      app = null;
      await sync(true);
    }
    throw new Error('Couldn’t save that. Try again.');
  }

  // A web page can't open other sites, so a job in the data repository reads recipe links and leaves the answer there.
  const reads = new Map();
  const tidy = (v) => { try { return new URL(String(v).trim()).href; } catch { return null; } };
  function warm(urls) {
    if (!me || !base) return;
    const known = new Set(base.data.tables.recipes.filter((r) => !r.archived).map((r) => r.source_url));
    const fresh = [...new Set(urls.map(tidy))].filter((u) => u && !known.has(u) && !reads.has(u));
    if (!fresh.length) return;
    const answer = (async () => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      for (let turn = 0; ; turn++) {
        const { status } = await github('PUT', `contents/requests/${id}.json`, { message: 'Read recipe links', content: encode(JSON.stringify({ urls: fresh })) });
        if (status === 201) break;
        if (status !== 409 || turn > 4) throw new Error('GitHub didn’t take the request');
        await pause(500);
      }
      for (let i = 0; i < 50; i++) {
        await pause(3000);
        const { status, data } = await github('GET', `contents/results/${id}.json`);
        if (status === 200) return JSON.parse(decode(data.content)).results;
      }
      throw new Error('Reading it took too long');
    })();
    for (const u of fresh) {
      const one = answer.then((r) => r[u] ?? { error: 'It wasn’t read' }).catch((e) => ({ error: e.message }));
      reads.set(u, one);
      one.then((r) => { if (r.error) setTimeout(() => reads.delete(u), 5000); }); // a failed link can be tried again
    }
  }

  let queue = Promise.resolve();
  const inTurn = (run) => { const p = queue.then(run); queue = p.catch(() => {}); return p; };
  const fail = (e) => ({ status: me ? 503 : 401, data: { error: e.message } });

  return {
    warm,
    async request(method, path, body = {}) {
      try {
        if (path === '/api/login') {
          if (!keys) return { status: 503, data: { error: 'Signing in isn’t set up yet.' } };
          const opened = await openKey(body.password ?? '', keys.locks);
          if (!opened) return { status: 401, data: { error: 'That password didn’t match.' } };
          return await inTurn(async () => {
            me = { ...opened, repo: keys.repo }; base = null; app = null;
            try { await sync(true); } catch (e) { forget(); throw e; }
            storage.setItem('meals-for-two', JSON.stringify(me));
            return call('GET', '/api/me');
          });
        }
        if (path === '/api/logout') return await inTurn(async () => { forget(); await build(); return { status: 200, data: {} }; });
        if (me && body.url && !body.text && /^\/api\/(ideas\/link|import)$/.test(path)) {
          await inTurn(() => sync());
          warm([body.url]);
          await reads.get(tidy(body.url));
        }
        return await inTurn(async () => {
          await sync();
          return me && (method !== 'GET' || path.startsWith('/api/ideas')) ? change(method, path, body) : call(method, path, body);
        });
      } catch (e) { return fail(e); }
    },
  };
}

export async function start() {
  const here = (path) => new URL(path, import.meta.url).href;
  const script = document.createElement('script');
  script.src = here('../vendor/sql-wasm.js');
  await new Promise((done, failed) => { script.onload = done; script.onerror = () => failed(new Error('The app didn’t load.')); document.head.append(script); });
  const [SQL, keys] = await Promise.all([
    window.initSqlJs({ locateFile: () => here('../vendor/sql-wasm.wasm') }),
    fetch(here('../key.json'), { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return createHosted({ SQL, keys, storage: localStorage, fetch: (...a) => fetch(...a) });
}
