// Builds the GitHub Pages version into dist/: the screens, the app code the browser needs, and SQLite for the browser.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });
cpSync(`${root}public`, `${root}dist`, { recursive: true });
mkdirSync(`${root}dist/src`);
for (const f of ['app', 'foods', 'hosted', 'ideas', 'import', 'ingredients', 'locked-key', 'schema', 'simplify', 'snapshot', 'starters']) cpSync(`${root}src/${f}.js`, `${root}dist/src/${f}.js`);
cpSync(`${root}vendor`, `${root}dist/vendor`, { recursive: true });
const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://api.github.com; manifest-src 'self'; form-action 'self'; base-uri 'none'";
const page = readFileSync(`${root}public/index.html`, 'utf8');
writeFileSync(`${root}dist/index.html`, page.replace('<html lang="en">', '<html lang="en" data-hosted>').replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${policy}">\n  <meta name="referrer" content="no-referrer">`));
console.log('Built dist/');
