import { findFood, listName, normalise, singular, NUTRIENTS } from './foods.js';

const FRACTIONS = { '¼': .25, '½': .5, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': .125, '⅜': .375, '⅝': .625, '⅞': .875, '⅕': .2, '⅙': 1 / 6 };
const ML = { tsp: 4.93, tbsp: 14.79, cup: 236.6, ml: 1, l: 1000, floz: 29.57, pint: 473, quart: 946 };
const GRAMS = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };
const UNIT_NAMES = {
  tsp: 'tsp', teaspoon: 'tsp', t: 'tsp', tbsp: 'tbsp', tbs: 'tbsp', tablespoon: 'tbsp', cup: 'cup', c: 'cup',
  ml: 'ml', milliliter: 'ml', millilitre: 'ml', l: 'l', liter: 'l', litre: 'l', pint: 'pint', quart: 'quart',
  g: 'g', gram: 'g', kg: 'kg', kilogram: 'kg', oz: 'oz', ounce: 'oz', lb: 'lb', pound: 'lb',
};
const COUNT_UNITS = ['clove', 'can', 'tin', 'jar', 'bunch', 'head', 'slice', 'stalk', 'handful', 'pinch', 'sprig', 'fillet', 'piece', 'block', 'package', 'packet', 'bulb', 'ear', 'loaf', 'ball', 'bundle', 'stick', 'inch', 'leaf', 'dash'];
const UNIT_GRAMS = { can: 400, jar: 300, bunch: 80, head: 400, slice: 30, stalk: 40, handful: 30, pinch: .4, dash: .6, sprig: 1, package: 400, packet: 400, clove: 3, leaf: .5, inch: 10 };

const NUM = String.raw`\d+(?:\.\d+)?`;
const NUMBER = new RegExp(String.raw`^(?:(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(${NUM}))`);

function readNumber(text) {
  const m = NUMBER.exec(text);
  if (!m) return null;
  let value = m[1] ? +m[1] + m[2] / m[3] : m[4] ? m[4] / m[5] : +m[6];
  let rest = text.slice(m[0].length);
  if (!Number.isFinite(value)) return null;
  const extra = /^\s*\+(\d*\.\d+)/.exec(rest); // "1½" is rewritten to "1 +0.5"
  if (extra) { value += +extra[1]; rest = rest.slice(extra[0].length); }
  return { value, rest };
}

const unitOf = (word) => {
  const clean = word.toLowerCase().replace(/\.$/, '');
  return UNIT_NAMES[clean] ?? UNIT_NAMES[singular(clean)] ?? (COUNT_UNITS.includes(singular(clean)) ? singular(clean).replace('tin', 'can') : null);
};

/** Reads one ingredient line, such as "1½ cups baby spinach, chopped". */
export function parseIngredient(line) {
  const raw = String(line).trim();
  let text = raw.replace(/^[-*•▢]\s*/, '').replace(/⁄/g, '/')
    .replace(/(\d)\s*([¼½¾⅓⅔⅛⅜⅝⅞⅕⅙])/g, (_, n, f) => `${n} +${FRACTIONS[f]}`)
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞⅕⅙]/g, (f) => String(FRACTIONS[f]))
    .replace(/fl\.?\s*oz\.?|fluid ounces?/gi, 'floz');

  let quantity = null, unit = null, packGrams = null;
  const first = readNumber(text);
  if (first) {
    quantity = first.value;
    text = first.rest;
    const range = /^\s*(?:-|–|—|to|or)\s*/i.exec(text);
    const second = range && readNumber(text.slice(range[0].length));
    if (second) { quantity = second.value; text = second.rest; } // buy enough for the top of a range
  } else if (/^(?:(?:large|small|big|generous) )?(?:pinch|handful|dash|bunch)\b/i.test(text)) {
    quantity = 1;
    text = ` ${text.replace(/^(?:large|small|big|generous) /i, '')}`;
  } else if (/^an?\s/i.test(text)) {
    quantity = 1;
    text = text.replace(/^an?\s+/i, '');
  }
  const pack = /^\s*\(?\s*(\d+(?:\.\d+)?)[\s-]*(oz|ounces?|g|grams?|ml|lb|pounds?)\.?\)?[\s-]+(?=(?:cans?|tins?|jars?|packages?|packets?|blocks?|fillets?|pieces?)\b)/i.exec(text);
  if (pack && quantity !== null) {
    const packUnit = unitOf(pack[2]);
    packGrams = pack[1] * (GRAMS[packUnit] ?? 1);
    text = text.slice(pack[0].length);
  }
  text = text.replace(/^\s*(?:heaping|heaped|level|scant|packed|small|large|medium|big|whole|generous)\s+(?=\S+\s)/i, (m) => (/small|large|medium/i.test(m) ? m : ''));
  const word = /^\s*([a-zA-Z]+\.?)(?=[\s,/(]|$)/.exec(text);
  const found = word && (word[1] === 'T' ? 'tbsp' : word[1].toLowerCase() === 'floz' ? 'floz' : unitOf(word[1]));
  // "1 head of garlic" has a unit; "2 leeks" does not.
  if (found && quantity !== null && text.slice(word[0].length).trim()) {
    unit = found;
    text = text.slice(word[0].length);
  }
  const name = text.replace(/^\s*\/\s*[\d.]+\s*[a-z]+/i, '').replace(/\([^)]*\)/g, ' ').replace(/^\s*(?:of|packed)\s+/i, '')
    .replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim() || raw;
  const food = findFood(name);
  return { raw, quantity, unit, name, food, grams: toGrams({ quantity, unit, food, packGrams }) };
}

function toGrams({ quantity, unit, food, packGrams }) {
  if (quantity === null) return null;
  if (GRAMS[unit]) return quantity * GRAMS[unit];
  if (!food) return null;
  if (ML[unit]) return food.cup ? quantity * ML[unit] / ML.cup * food.cup : null;
  if (unit === null) return food.each ? quantity * food.each : packGrams ? quantity * packGrams : null;
  if (food.units[unit]) return quantity * food.units[unit];
  if (packGrams) return quantity * packGrams;
  return UNIT_GRAMS[unit] ? quantity * UNIT_GRAMS[unit] : food.each ? quantity * food.each : null;
}

/** Estimates nutrition for one serving, and lists the lines it had to leave out. */
export function estimateNutrition(lines, servings) {
  const total = Object.fromEntries(NUTRIENTS.map((n) => [n, 0]));
  const skipped = [];
  for (const line of lines) {
    const item = parseIngredient(line);
    if (item.food && item.grams !== null) {
      for (const n of NUTRIENTS) total[n] += item.food.per100[n] * item.grams / 100;
    } else if (item.food?.aisle !== 'spices' && item.food?.aisle !== 'none') {
      skipped.push(item.raw);
    }
  }
  const per = Math.max(Number(servings) || 1, 0.25);
  return { perServing: Object.fromEntries(NUTRIENTS.map((n) => [n, Math.round(total[n] / per)])), skipped };
}

const PREP = /\b(?:fresh|freshly|finely|roughly|coarsely|thinly|chopped|sliced|diced|minced|grated|shredded|peeled|cooked|drained|rinsed|large|small|medium|ripe|optional|to taste|for serving|as needed|plus more)\b/gi;

export function itemKey(item) {
  if (item.food) return item.food.name;
  return normalise(item.name.split(',')[0].replace(PREP, ' ')) || normalise(item.name) || 'item';
}

const trim = (n) => {
  const whole = Math.floor(n + 1e-6), part = n - whole;
  const near = [[0, ''], [.25, '¼'], [1 / 3, '⅓'], [.5, '½'], [2 / 3, '⅔'], [.75, '¾'], [1, '+']]
    .reduce((best, f) => (Math.abs(f[0] - part) < Math.abs(best[0] - part) ? f : best));
  if (near[1] === '+') return String(whole + 1);
  if (!whole && !near[1]) return '¼';
  return `${whole || ''}${near[1]}`;
};

function showVolume(ml) {
  if (ml >= ML.cup * .24) { const cups = ml / ML.cup; return `${trim(cups)} ${cups > 1.1 ? 'cups' : 'cup'}`; }
  if (ml >= ML.tbsp * .95) return `${trim(ml / ML.tbsp)} tbsp`;
  return `${trim(ml / ML.tsp)} tsp`;
}
const showMass = (g) => (g >= 450 ? `${trim(g / GRAMS.lb)} lb` : `${trim(g / GRAMS.oz)} oz`);
const PLURAL = { leaf: 'leaves', loaf: 'loaves', bunch: 'bunches', pinch: 'pinches', inch: 'inches', dash: 'dashes' };

/** Adds up ingredient lines across recipes. `uses` is [{ line, scale, recipe }]. */
export function combine(uses) {
  const items = new Map();
  for (const { line, scale = 1, recipe } of uses) {
    const item = parseIngredient(line);
    if (item.food?.aisle === 'none') continue;
    const key = itemKey(item);
    const entry = items.get(key) ?? { key, name: listName(key), aisle: item.food?.aisle ?? 'other', ml: 0, g: 0, counts: {}, recipes: new Set() };
    if (item.quantity !== null) {
      const q = item.quantity * scale;
      if (ML[item.unit]) entry.ml += q * ML[item.unit];
      else if (GRAMS[item.unit]) entry.g += q * GRAMS[item.unit];
      else entry.counts[item.unit ?? ''] = (entry.counts[item.unit ?? ''] ?? 0) + q;
    }
    if (recipe) entry.recipes.add(recipe);
    items.set(key, entry);
  }
  return [...items.values()].map(({ ml, g, counts, recipes, ...entry }) => {
    const parts = Object.entries(counts).map(([unit, n]) => {
      const up = Math.ceil(n - .05) || 1; // nobody buys 1.3 onions
      return unit ? `${up} ${up > 1 ? PLURAL[unit] ?? `${unit}s` : unit}` : String(up);
    });
    if (g) parts.push(showMass(g));
    if (ml) parts.push(showVolume(ml));
    return { ...entry, amount: parts.join(' + '), recipes: [...recipes] };
  });
}
