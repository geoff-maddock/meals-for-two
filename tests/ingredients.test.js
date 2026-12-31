import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIngredient, estimateNutrition, combine, itemKey } from '../src/ingredients.js';
import { findFood, FOODS } from '../src/foods.js';

const read = (line) => { const p = parseIngredient(line); return [p.quantity, p.unit, p.food?.name]; };

test('reads quantities, units and foods', () => {
  assert.deepEqual(read('1½ cups baby spinach, chopped'), [1.5, 'cup', 'spinach']);
  assert.deepEqual(read('1 1/2 tbsp. olive oil'), [1.5, 'tbsp', 'olive oil']);
  assert.deepEqual(read('5 to 6 ounces baby spinach (5 to 6 cups packed)'), [6, 'oz', 'spinach']);
  assert.deepEqual(read('10 large eggs'), [10, null, 'egg']);
  assert.deepEqual(read('3 cloves garlic, minced'), [3, 'clove', 'garlic']);
  assert.deepEqual(read('1 (15-ounce) can chickpeas, drained'), [1, 'can', 'chickpea']);
  assert.deepEqual(read('½ cup/3 ounces crumbled feta'), [0.5, 'cup', 'feta']);
  assert.deepEqual(read('2 leeks'), [2, null, 'leek']);
  assert.deepEqual(read('Kosher salt and black pepper'), [null, null, 'black pepper']);
  assert.deepEqual(read('a handful of parsley'), [1, 'handful', 'parsley']);
  assert.deepEqual(read('500g salmon fillet'), [500, 'g', 'salmon']);
});

test('tells similar foods apart', () => {
  for (const [phrase, food] of [['butter beans', 'white bean'], ['peanut butter', 'peanut butter'], ['coconut milk', 'coconut milk'],
    ['chicken stock', 'stock'], ['rice vinegar', 'vinegar'], ['red pepper flakes', 'red pepper flake'], ['1 red pepper', 'bell pepper'],
    ['sweet potatoes', 'sweet potato'], ['boneless, skinless chicken thighs', 'chicken thigh'], ['eggplant', 'eggplant'],
    ['olives', 'olive'], ['tomatoes', 'tomato'], ['sun-dried tomatoes', 'sun-dried tomato'], ['bay leaves', 'bay leaf'],
    ['brussels sprouts', 'brussels sprout'], ['Swiss chard', 'chard'], ['mixed berries', 'berries'], ['green beans', 'green bean'], ['fennel seeds', 'fennel seed'], ['long green chillies', 'hot chile'], ['green chilies', 'hot chile']]) {
    assert.equal(findFood(phrase)?.name, food, phrase);
  }
  assert.equal(findFood('dragon fruit'), null);
});

test('every food in the table is complete and finds itself', () => {
  for (const food of FOODS) {
    assert.ok(Object.values(food.per100).every(Number.isFinite), food.name);
    assert.equal(findFood(food.name)?.name, food.name);
  }
});

test('estimates nutrition per serving and says what it left out', () => {
  const { perServing, skipped } = estimateNutrition(['4 eggs', '1 tbsp olive oil', 'salt', '1 dragon fruit', 'feta, for serving'], 2);
  assert.ok(perServing.kcal > 190 && perServing.kcal < 215, String(perServing.kcal));
  assert.equal(perServing.protein, 13);
  assert.deepEqual(skipped, ['1 dragon fruit', 'feta, for serving']);
});

test('a drained can of beans is not counted as a full 15 ounces', () => {
  assert.equal(parseIngredient('1 (15-ounce) can chickpeas').grams, 250);
});

test('combines the same food across recipes and scales it', () => {
  const items = combine([
    { line: '1 cup baby spinach', recipe: 'A' }, { line: '2 cups spinach, chopped', scale: 2, recipe: 'B' },
    { line: '1 onion', scale: .5 }, { line: '1 red onion' }, { line: '1 lb salmon' }, { line: '1 cup water' }, { line: '2 cans chickpeas' },
  ]);
  const get = (key) => items.find((i) => i.key === key);
  assert.equal(get('spinach').amount, '5 cups');
  assert.deepEqual(get('spinach').recipes, ['A', 'B']);
  assert.equal(get('onion').amount, '2');
  assert.equal(get('salmon').amount, '1 lb');
  assert.equal(get('chickpea').amount, '2 cans');
  assert.equal(get('water'), undefined);
});

test('unknown foods still get a steady key', () => {
  assert.equal(itemKey(parseIngredient('2 fresh dragon fruits, sliced')), itemKey(parseIngredient('1 dragon fruit')));
});
