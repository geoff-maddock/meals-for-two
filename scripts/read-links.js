// Runs as a GitHub job in the private data repository: reads the recipe links asked for there and saves what it found.
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fetchPage } from '../src/fetch-page.js';
import { fromHtml } from '../src/import.js';

const read = async (url) => {
  try {
    const draft = fromHtml(await fetchPage(url), url);
    return draft ? { draft } : { draft: null };
  } catch (e) { return { error: e.message }; }
};
const files = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => /^[\w-]+\.json$/.test(f)) : []);

mkdirSync('results', { recursive: true });
for (const f of files('results')) if (Date.now() - Date.parse(JSON.parse(readFileSync(`results/${f}`, 'utf8')).at) > 864e5) unlinkSync(`results/${f}`);
for (const f of files('requests')) {
  let urls = [];
  try { urls = JSON.parse(readFileSync(`requests/${f}`, 'utf8')).urls.filter((u) => typeof u === 'string').slice(0, 10); } catch { /* not a request */ }
  const results = Object.fromEntries(await Promise.all(urls.map(async (u) => [u, await read(u)])));
  writeFileSync(`results/${f}`, JSON.stringify({ at: new Date().toISOString(), results }));
  unlinkSync(`requests/${f}`);
  console.log(`Read ${urls.length} link(s)`);
}
