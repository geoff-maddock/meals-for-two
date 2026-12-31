// Builds the GitHub Pages version into dist/: the screens, the app code the browser needs, and SQLite for the browser.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });
cpSync(`${root}public`, `${root}dist`, { recursive: true });
mkdirSync(`${root}dist/src`);
for (const f of ['app', 'foods', 'hosted', 'ideas', 'import', 'ingredients', 'locked-key', 'nutrition', 'schema', 'simplify', 'snapshot', 'starters']) cpSync(`${root}src/${f}.js`, `${root}dist/src/${f}.js`);
cpSync(`${root}vendor`, `${root}dist/vendor`, { recursive: true });
// Each version gets its own folder, so a browser never mixes old and new files.
const hash = createHash('sha256');
for (const f of readdirSync(`${root}dist`, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`).sort()) hash.update(readFileSync(f));
const version = `v-${hash.digest('hex').slice(0, 10)}`;
mkdirSync(`${root}dist/${version}`);
for (const f of ['app.js', 'style.css', 'key.json', 'src', 'vendor']) if (existsSync(`${root}dist/${f}`)) renameSync(`${root}dist/${f}`, `${root}dist/${version}/${f}`);
const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://api.github.com; manifest-src 'self'; form-action 'self'; base-uri 'none'";
const page = readFileSync(`${root}public/index.html`, 'utf8');
writeFileSync(`${root}dist/index.html`, page.replace('"style.css"', `"${version}/style.css"`).replace('"app.js"', `"${version}/app.js"`).replace('<html lang="en">', '<html lang="en" data-hosted>').replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${policy}">\n  <meta name="referrer" content="no-referrer">`));
console.log('Built dist/');
