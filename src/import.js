// Turns a recipe page or pasted text into a draft that the person checks before saving.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' };

export function plain(html) {
  return String(html ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, code) => {
      if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
      const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
    }).replace(/\s+/g, ' ').trim();
}

const list = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const isRecipe = (node) => list(node?.['@type']).some((t) => /(^|\/)Recipe$/i.test(String(t)));

function findRecipe(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (!Array.isArray(node) && isRecipe(node)) return node;
  for (const child of Object.values(node)) {
    const hit = findRecipe(child, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export function minutesFrom(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/i.exec(String(iso ?? ''));
  if (!m) return null;
  return ((+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0)) || null;
}

const firstNumber = (v) => { const m = /\d+(\.\d+)?/.exec(String(v ?? '').replace(/(\d),(?=\d{3})/g, '$1')); return m ? Math.round(Number(m[0])) : null; };

const steps = (value) => list(value).flatMap((s) => {
  if (typeof s === 'string') return s.split(/\n+/).map(plain);
  if (s?.itemListElement) return steps(s.itemListElement);
  return [plain(s?.text ?? s?.name)];
}).filter(Boolean);

export function fromHtml(html, url) {
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(body.trim().replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    const r = findRecipe(data);
    if (!r) continue;
    const ingredients = list(r.recipeIngredient ?? r.ingredients).map(plain).filter(Boolean);
    if (!ingredients.length) continue;
    const n = r.nutrition ?? {};
    const nutrition = {
      kcal: firstNumber(n.calories), protein: firstNumber(n.proteinContent), carbs: firstNumber(n.carbohydrateContent),
      fat: firstNumber(n.fatContent), fiber: firstNumber(n.fiberContent),
    };
    return {
      title: plain(r.name) || 'Imported recipe', sourceUrl: url,
      servings: list(r.recipeYield).map(firstNumber).find(Boolean) ?? 4,
      minutes: minutesFrom(r.totalTime) ?? ((minutesFrom(r.prepTime) ?? 0) + (minutesFrom(r.cookTime) ?? 0) || null),
      category: list(r.recipeCategory).map(plain).join(' '), ingredients, steps: steps(r.recipeInstructions),
      nutrition: nutrition.kcal && nutrition.protein !== null ? nutrition : null,
    };
  }
  return fromMarkup(html, url);
}

// Pages without recipe data for search engines: look for the older inline markup, then for plain headings.
function fromMarkup(html, url) {
  const title = plain(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]) || 'Imported recipe';
  const marked = (name) => [...html.matchAll(new RegExp(`<(\\w+)[^>]*itemprop=["'][^"']*\\b${name}\\b[^"']*["'][^>]*>([\\s\\S]*?)</\\1>`, 'gi'))].map((m) => m[2]);
  const items = marked('(?:recipeIngredient|ingredients)').map(plain).filter(Boolean);
  const asText = (part) => part.replace(/<(script|style|nav|footer|svg|noscript|form)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/\s+/g, ' ').replace(/<\/?(?:p|li|ul|ol|div|h\d|br|tr|section|article)\b[^>]*>/gi, '\n');
  const read = items.length > 1
    ? { title, sourceUrl: url, servings: 4, minutes: null, ingredients: items, steps: marked('recipeInstructions').flatMap((s) => asText(s).split('\n')).map(plain).filter(Boolean), nutrition: null }
    : fromText(`${title}\n${asText(html)}`);
  // This is a guess, so it has to look like a recipe, and the person checks it before it's saved.
  const amounts = read?.ingredients.filter((l) => l.length < 160 && /^[\d¼½¾⅓⅔⅛]/.test(l)).length ?? 0;
  if (amounts < 2 || !read.steps.length) return null;
  return { ...read, sourceUrl: url, steps: read.steps.filter((s) => s.length > 15).slice(0, 15), ingredients: read.ingredients.filter((l) => l.length < 160).slice(0, 40), guessed: true };
}

const INGREDIENTS = /^(?:ingredients?|what you(?:'|’)ll need)\b[^a-z]*$/i;
const METHOD = /^(?:preparation|method|directions?|instructions?|steps?|how to make it)\b[^a-z]*$/i;
const END = /^(?:notes?|tips?|nutrition(?:al)?(?: information| facts)?|comments?|private notes)\b[^a-z]*$/i;
const NOISE = /^(?:advertisement|\[?skip advertisement|save|give|share|print|media \d|add to (?:your )?grocery|\[?ingredient substitution|step \d+$|rating|published|by )/i;

export function fromText(text) {
  const lines = String(text).split(/\r?\n/).map((l) => plain(l.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')).replace(/^(?:[-*•▢]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  if (!lines.length) return null;
  const draft = { title: lines[0].slice(0, 200), sourceUrl: null, servings: 2, minutes: null, ingredients: [], steps: [], nutrition: null };
  const link = /https?:\/\/[^\s)\]]+/.exec(text);
  if (link) draft.sourceUrl = link[0];
  let part = 'intro';
  const headed = lines.some((l) => INGREDIENTS.test(l));
  for (const [i, line] of lines.entries()) {
    const yieldMatch = /^(?:yield|serves|servings|makes)\b\D*(\d+)/i.exec(line);
    if (yieldMatch) { draft.servings = Number(yieldMatch[1]); continue; }
    const time = /^(?:total time)\D*(?:(\d+)\s*h\w*)?\D*(?:(\d+)\s*m\w*)?/i.exec(line);
    if (time) {
      const next = /^(?:(\d+)\s*h\w*)?\s*(?:(\d+)\s*m\w*)?$/i.exec(lines[i + 1] ?? '');
      const from = time[1] || time[2] ? time : next;
      if (from) draft.minutes = ((+from[1] || 0) * 60 + (+from[2] || 0)) || null;
      continue;
    }
    if (INGREDIENTS.test(line)) { part = 'ingredients'; continue; }
    if (METHOD.test(line)) { part = 'steps'; continue; }
    if (END.test(line)) { part = 'end'; continue; }
    if (NOISE.test(line) || i === 0) continue;
    if (part === 'ingredients') draft.ingredients.push(line);
    else if (part === 'steps') draft.steps.push(line);
    else if (!headed && part === 'intro' && /^[\d¼½¾⅓⅔⅛]/.test(line) && line.length < 120) draft.ingredients.push(line);
    else if (!headed && draft.ingredients.length) draft.steps.push(line);
  }
  return draft;
}
