// A week of nutrition for one person, and what could fill the gaps. Everything here is an estimate.
import { FOODS } from './foods.js';
import { hasAvoided } from './ideas.js';
import { parseIngredient } from './ingredients.js';

// Fiber: the FDA Daily Value. Produce: WHO's 400 g a day, as 80 g portions, without potatoes. Fish: the American Heart Association's two servings a week.
// Protein needs depend on body weight, so 50 g (the FDA Daily Value) is only a starting point that each person can change.
export const GOALS = { protein: 50, fiber: 28, produce: 5, fish: 2 };
export const ENOUGH = 3; // full days needed before giving tips
const MAIN = ['breakfast', 'lunch', 'dinner'], CLOSE = 0.9;

const NOT_PRODUCE = new Set(['potato', 'sweet potato', 'tofu', 'tempeh', 'garlic', 'ginger', 'lemon', 'lime', 'basil', 'chive', 'cilantro', 'dill', 'mint', 'parsley', 'rosemary', 'thyme']);
const ALSO_PRODUCE = new Set(['pea', 'canned tomato', 'artichoke', 'kimchi']);
const FISH = new Set(['salmon', 'smoked salmon', 'white fish', 'tuna', 'sardine', 'shrimp']);
const isProduce = (food) => ALSO_PRODUCE.has(food.name) || (food.aisle === 'produce' && !NOT_PRODUCE.has(food.name));

/** Portions of fruit and vegetables, and grams of fish, in one serving of a recipe. */
export function groupsIn({ ingredients, servings }) {
  let produce = 0, fish = 0;
  for (const line of ingredients) {
    const { food, grams } = parseIngredient(line);
    if (!food || !grams) continue;
    if (isProduce(food)) produce += grams;
    if (FISH.has(food.name)) fish += grams;
  }
  return { produce: produce / servings / 80, fish: fish / servings };
}

/**
 * One person's week. A meal they marked counts as marked. Anything else on the plan is assumed eaten, one serving each.
 * plan: [{ id, date, slot, recipeId }], eaten: this person's rows, busy: this person's other plans, recipes: Map of id to recipe
 */
export function weekFor({ dates, plan, eaten, busy, recipes }) {
  const days = dates.map((date) => {
    const day = { date, kcal: 0, protein: 0, fiber: 0, produce: 0, fish: 0, full: true, detailed: true };
    let known = 0;
    for (const slot of [...MAIN, 'snack']) {
      const rows = eaten.filter((e) => e.date === date && e.slot === slot), marked = new Set(rows.map((e) => e.planId));
      const elsewhere = rows.some((e) => e.kind === 'out' || e.kind === 'own') || busy.some((b) => b.first <= date && b.last >= date && b.slots.includes(slot));
      const skipped = rows.some((e) => e.kind === 'skipped' && !e.planId); // the whole meal, not one dish
      const items = [
        ...rows.filter((e) => e.kind !== 'skipped').map((e) => ({ recipe: e.kind === 'ate' ? recipes.get(e.recipeId) : null, servings: e.servings, nutrition: e.nutrition })),
        ...(elsewhere || skipped ? [] : plan.filter((p) => p.date === date && p.slot === slot && !marked.has(p.id)).map((p) => ({ recipe: recipes.get(p.recipeId), servings: 1, nutrition: recipes.get(p.recipeId)?.nutrition }))),
      ];
      let fish = 0;
      for (const { recipe, servings, nutrition } of items) {
        if (nutrition) for (const n of ['kcal', 'protein', 'fiber']) day[n] += nutrition[n];
        if (!recipe) { day.detailed = false; continue; } // typed in by hand, so the fiber and vegetables aren't known
        const g = groupsIn(recipe);
        day.produce += g.produce * servings;
        fish += g.fish * servings;
      }
      if (fish >= 50) day.fish += 1;
      const missing = items.some((i) => !i.nutrition) || (elsewhere && !items.length);
      if (missing) day.full = false;
      else if (items.length && slot !== 'snack') known += 1;
      else if (slot !== 'snack' && !rows.length) day.full = false; // nothing planned or marked
    }
    if (known < 2) day.full = false;
    day.detailed &&= day.full;
    day.produce = Math.round(day.produce * 10) / 10;
    return day;
  });
  const mean = (n, rows, digits = 0) => (rows.length ? Math.round(rows.reduce((s, d) => s + d[n], 0) / rows.length * 10 ** digits) / 10 ** digits : null);
  const full = days.filter((d) => d.full), detailed = days.filter((d) => d.detailed);
  return {
    days, counted: full.length, detailed: detailed.length, fish: days.reduce((s, d) => s + d.fish, 0),
    average: { kcal: mean('kcal', full), protein: mean('protein', full), fiber: mean('fiber', detailed), produce: mean('produce', detailed, 1) },
  };
}

// Easy things to add to a day: food, grams, and how to say the amount.
const ADD = {
  protein: [['greek yogurt', 185, '¾ cup Greek yogurt'], ['egg', 100, '2 eggs'], ['cottage cheese', 113, '½ cup cottage cheese'], ['edamame', 78, '½ cup edamame'], ['tuna', 110, '1 can of tuna'], ['tofu', 100, '¼ block of tofu'], ['chickpea', 125, '½ can of chickpeas'], ['pumpkin seed', 32, '¼ cup pumpkin seeds']],
  fiber: [['chickpea', 125, '½ can of chickpeas'], ['berries', 145, '1 cup berries'], ['chia seed', 20, '2 tbsp chia seeds'], ['pear', 178, '1 pear'], ['avocado', 75, '½ avocado'], ['pea', 70, '½ cup peas'], ['apple', 180, '1 apple'], ['almond', 35, '¼ cup almonds']],
  produce: [['berries', 145, '1 cup berries'], ['apple', 180, '1 apple'], ['orange', 140, '1 orange'], ['broccoli', 135, '1½ cups broccoli'], ['spinach', 60, '2 cups spinach'], ['bell pepper', 150, '1 bell pepper'], ['carrot', 122, '2 carrots'], ['banana', 118, '1 banana'], ['tomato', 120, '1 tomato']],
};
const byName = new Map(FOODS.map((f) => [f.name, f]));

/** What's low, and what would help. `status` maps a food to 'home' or 'list'. */
export function tipsFor({ week, goals, recipes, planned, avoid = [], status = new Map(), dislikes = () => false }) {
  const tips = [];
  const allowed = recipes.filter((r) => !planned.has(r.id) && !dislikes(r) && !hasAvoided(r, avoid) && r.slots.some((s) => s === 'lunch' || s === 'dinner'));
  const best = (value, min) => allowed.map((r) => ({ id: r.id, title: r.title, amount: Math.round(value(r)) })).filter((r) => r.amount >= min).sort((a, b) => b.amount - a.amount)[0] ?? null;
  for (const need of ['protein', 'fiber', 'produce']) {
    const days = week.days.filter((d) => (need === 'protein' ? d.full : d.detailed)), average = week.average[need];
    if (days.length < ENOUGH || average >= goals[need] * CLOSE) continue;
    const short = goals[need] - average;
    const add = ADD[need].filter(([name]) => !hasAvoided({ title: '', ingredients: [name] }, avoid)).map(([name, grams, label]) => {
      const amount = need === 'produce' ? grams / 80 : byName.get(name).per100[need] * grams / 100;
      return { name, label, amount: need === 'produce' ? Math.round(amount * 2) / 2 : Math.round(amount), status: status.get(name) ?? null };
    }).map((a, i) => ({ ...a, rank: (a.status === 'home' ? 0 : a.status === 'list' ? 1 : 2) * 10 + i })).sort((a, b) => a.rank - b.rank).slice(0, 3).map(({ rank, ...a }) => a);
    const lowest = [...days].sort((a, b) => a[need] - b[need])[0];
    tips.push({ need, average, goal: goals[need], short: Math.round(short * 10) / 10, lowest: { date: lowest.date, amount: lowest[need] }, add,
      recipe: need === 'produce' ? null : best((r) => r.nutrition?.[need] ?? 0, need === 'protein' ? 25 : 8) });
  }
  if (week.counted >= 5 && week.fish < goals.fish) {
    tips.push({ need: 'fish', average: week.fish, goal: goals.fish, short: goals.fish - week.fish, add: [], recipe: best((r) => groupsIn(r).fish, 50) });
  }
  return tips;
}
