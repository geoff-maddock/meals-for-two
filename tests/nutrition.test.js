import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GOALS, groupsIn, tipsFor, weekFor } from '../src/nutrition.js';

const dates = ['04', '05', '06', '07', '08', '09', '10'].map((d) => `2027-01-${d}`);
const plain = { ingredients: ['1 cup rice'], servings: 1, nutrition: { kcal: 500, protein: 10, fiber: 4 } };
const cod = { ingredients: ['2 cod fillets', '4 carrots', '1 potato', '1 handful parsley'], servings: 2, nutrition: { kcal: 300, protein: 30, fiber: 6 } };
const recipes = new Map([[1, plain], [2, cod]]);
const meals = (n, recipeId = 1) => dates.slice(0, n).flatMap((date, d) => ['breakfast', 'lunch', 'dinner'].map((slot, s) => ({ id: d * 3 + s + 1, date, slot, recipeId })));
const week = (o) => weekFor({ dates, plan: [], eaten: [], busy: [], recipes, ...o });

test('fruit and vegetable portions leave out potatoes and herbs', () => {
  const g = groupsIn(cod);
  assert.ok(Math.abs(g.produce - 4 * 61 / 2 / 80) < .01);
  assert.ok(g.fish >= 50);
});

test('planned meals count as eaten until someone says otherwise', () => {
  const plan = meals(3);
  assert.deepEqual([week({ plan }).counted, week({ plan }).average.protein], [3, 30]);
  const row = { date: dates[0], slot: 'dinner', planId: 3, servings: 2, kind: 'ate', recipeId: 1, nutrition: { kcal: 1000, protein: 20, fiber: 8 } };
  assert.equal(week({ plan, eaten: [row] }).days[0].protein, 40);
  const skipped = week({ plan, eaten: [{ ...row, kind: 'skipped', nutrition: null }] }).days[0];
  assert.deepEqual([skipped.protein, skipped.full], [20, true]);
});

test('days that aren’t fully known stay out of the averages', () => {
  const plan = meals(3), out = { date: dates[0], slot: 'dinner', planId: 3, servings: 1, kind: 'out', nutrition: null };
  assert.equal(week({ plan, eaten: [out] }).counted, 2);
  const typed = week({ plan, eaten: [{ ...out, nutrition: { kcal: 700, protein: 25, fiber: 0 } }] });
  assert.deepEqual([typed.counted, typed.detailed], [3, 2]); // calories known, fiber not
  assert.equal(week({ plan, busy: [{ first: dates[1], last: dates[2], slots: ['lunch'] }] }).counted, 1);
  assert.equal(week({ plan: plan.slice(0, 2) }).counted, 0);
});

test('tips name the gap, the lowest day and foods you already have first', () => {
  const library = [{ id: 1, title: 'Rice', slots: ['dinner'], ...plain }, { id: 2, title: 'Cod', slots: ['dinner'], ...cod }];
  const run = (o) => tipsFor({ week: week({ plan: meals(7) }), goals: GOALS, recipes: library, planned: new Set([1]), ...o });
  const tips = run({ status: new Map([['pear', 'home']]) });
  assert.deepEqual(tips.map((t) => t.need), ['protein', 'fiber', 'produce', 'fish']);
  assert.deepEqual([tips[1].add[0].name, tips[1].add[0].status, tips[0].recipe.id, tips[3].recipe.id], ['pear', 'home', 2, 2]);
  assert.ok(!run({ avoid: ['dairy'] })[0].add.some((a) => a.name === 'greek yogurt'));
  assert.equal(run({ avoid: ['fish'] }).at(-1).recipe, null);
  assert.deepEqual(run({ week: week({ plan: meals(2) }) }), []);
  assert.deepEqual(run({ week: week({ plan: meals(7, 2) }), goals: { ...GOALS, fiber: 18, produce: 4 } }), []);
});

test('fending for yourself counts like eating out, and skipping a whole meal leaves out its dishes', () => {
  const plan = meals(3), row = { date: dates[0], slot: 'dinner', planId: null, servings: 1, nutrition: null };
  assert.equal(week({ plan, eaten: [{ ...row, kind: 'own' }] }).counted, 2);
  assert.equal(week({ plan, eaten: [{ ...row, kind: 'own', nutrition: { kcal: 600, protein: 25, fiber: 0 } }] }).days[0].protein, 45);
  const skipped = week({ plan, eaten: [{ ...row, kind: 'skipped' }] }).days[0];
  assert.deepEqual([skipped.protein, skipped.full], [20, true]);
});
