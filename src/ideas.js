// Weekly ideas: a plain scoring rule, so there is no paid service and every pick can say why it was made.
import { AVOID_GROUPS, normalise } from './foods.js';
import { parseIngredient } from './ingredients.js';

const WANT = { dinner: 5, lunch: 2, breakfast: 2 };
const PROTEINS = ['fish', 'shellfish', 'chicken', 'turkey', 'pork', 'beef', 'eggs', 'vegan', 'vegetarian'];
const STAPLES = new Set(['salt', 'black pepper', 'olive oil', 'neutral oil', 'garlic', 'water', 'onion', 'lemon']);

function random(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

export const foodsIn = (recipe) => new Set(recipe.ingredients.map((l) => parseIngredient(l).food?.name).filter(Boolean));

/** True when a recipe names something on the "won't eat" list. */
export function hasAvoided(recipe, avoid) {
  const foods = foodsIn(recipe);
  const text = ` ${normalise([recipe.title, ...recipe.ingredients].join(' '))} `;
  return avoid.some((word) => {
    const key = normalise(word);
    if (!key) return false;
    const group = AVOID_GROUPS[key] ?? AVOID_GROUPS[key.replace(/^tree /, '')];
    return text.includes(` ${key} `) || group?.some((food) => foods.has(food));
  });
}

const listWords = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]);

/**
 * recipes: [{ id, title, slots, tags, ingredients, nutrition, ratings: { user: 1 | -1 } }]
 * recent: Map of recipe id to days since it was last planned
 */
export function suggest({ recipes, pantry = [], recent = new Map(), avoid = [], users = [], seed = 1 }) {
  const roll = random(seed);
  const have = new Set(pantry);
  const liked = recipes.filter((r) => Object.values(r.ratings ?? {}).includes(1));
  const tagLove = new Map(), foodLove = new Map();
  for (const r of liked) {
    for (const t of r.tags) tagLove.set(t, (tagLove.get(t) ?? 0) + 1);
    for (const f of foodsIn(r)) if (!STAPLES.has(f)) foodLove.set(f, (foodLove.get(f) ?? 0) + 1);
  }

  const scored = recipes
    .filter((r) => !Object.values(r.ratings ?? {}).includes(-1) && !hasAvoided(r, avoid))
    .map((r) => {
      const foods = [...foodsIn(r)].filter((f) => !STAPLES.has(f));
      const fans = users.filter((u) => r.ratings?.[u.id] === 1);
      const onHand = foods.filter((f) => have.has(f));
      const loved = foods.filter((f) => foodLove.has(f));
      const days = recent.get(r.id);
      const n = r.nutrition;
      let score = roll() * 1.6 + fans.length * 1.5;
      if (fans.length > 1) score += 1;
      if (foods.length) score += 2 * onHand.length / foods.length + 1.5 * loved.length / foods.length;
      score += Math.min(1, r.tags.reduce((s, t) => s + (tagLove.get(t) ?? 0), 0) * .25);
      if (n?.kcal) score += Math.min(1, n.protein * 4 / n.kcal * 2) + Math.min(1, n.fiber / 12);
      if (days !== undefined && days < 21) score -= 3 * (1 - days / 28);

      const reasons = [];
      if (fans.length > 1) reasons.push('You both like it');
      else if (fans.length) reasons.push(`${fans[0].name} likes it`);
      if (onHand.length) reasons.push(`Uses the ${listWords(onHand.slice(0, 3))} you have`);
      if (!fans.length && loved.length) reasons.push(`Has ${listWords(loved.slice(0, 2))}, like meals you’ve hearted`);
      if (n?.fiber >= 10) reasons.push('High in fiber');
      else if (n?.protein >= 30) reasons.push('High in protein');
      if (!reasons.length) reasons.push(r.minutes && r.minutes <= 25 ? 'Quick to make' : 'Something different');
      return { recipe: r, score, reasons: reasons.slice(0, 2) };
    });

  const picks = [], used = new Set(), proteins = new Map();
  for (const [slot, count] of Object.entries(WANT)) {
    for (let i = 0; i < count; i++) {
      const value = ({ recipe, score }) => score - 1.3 * recipe.tags.filter((t) => PROTEINS.includes(t)).reduce((s, t) => s + (proteins.get(t) ?? 0), 0);
      const best = scored.filter((s) => s.recipe.slots.includes(slot) && !used.has(s.recipe.id)).sort((a, b) => value(b) - value(a))[0];
      if (!best) break;
      used.add(best.recipe.id);
      for (const t of best.recipe.tags) if (PROTEINS.includes(t)) proteins.set(t, (proteins.get(t) ?? 0) + 1);
      picks.push({ slot, recipeId: best.recipe.id, reasons: best.reasons });
    }
  }
  return picks;
}
