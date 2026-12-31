import test from 'node:test';
import assert from 'node:assert/strict';
import { guessSlots, guessTags, simpleIngredients, simpleSteps, simplify } from '../src/simplify.js';
import { fromHtml } from '../src/import.js';
import { parseIngredient } from '../src/ingredients.js';

test('tidies ingredient lines and keeps the amounts', () => {
  assert.deepEqual(simpleIngredients(['For the sauce:', '2 Tbsp butter ($0.20)', '1 small onion (diced)', '1 (15-ounce) can chickpeas (see note)', '2 medium cloves of garlic, (smashed into a paste)']),
    ['2 Tbsp butter', '1 small onion, diced', '1 (15-ounce) can chickpeas', '2 medium cloves of garlic, smashed into a paste']);
});

test('shortens steps without losing times or temperatures', () => {
  const { steps, storage } = simpleSteps([
    'Make the sauce. Meanwhile, simmer the tomatoes for 20 minutes, making sure they behave. This is my favorite part!',
    'Tip: use a big pan. Cook the chicken to 165°F (74°C). You can also grill it.', 'Enjoy!', 'Store in the fridge for up to 4 days.']);
  assert.deepEqual(steps, ['Simmer the tomatoes for 20 minutes.', 'Cook the chicken to 165°F (74°C).']);
  assert.equal(storage, 'Store in the fridge for up to 4 days.');
});

test('long methods become a handful of steps with nothing dropped', () => {
  const { steps } = simpleSteps(Array.from({ length: 16 }, (_, i) => `Do job ${i + 1}.`));
  assert.equal(steps.length, 6);
  assert.equal(steps.join(' '), Array.from({ length: 16 }, (_, i) => `Do job ${i + 1}.`).join(' '));
});

test('a method made only of asides is kept as it was', () => assert.deepEqual(simpleSteps(['Enjoy!']).steps, ['Enjoy!']));

test('only calls a recipe meat-free when every ingredient is understood', () => {
  const tags = (...ingredients) => guessTags({ title: 'x', ingredients, steps: [] });
  assert.deepEqual(tags('1 can chickpeas', '1 onion'), ['vegan']);
  assert.deepEqual(tags('1 can chickpeas', '2 oz feta'), ['vegetarian']);
  assert.deepEqual(tags('1 can chickpeas', '1 mystery thing'), []);
  assert.deepEqual(tags('1 onion', '2 cups chicken stock'), []);
  assert.deepEqual(tags('2 salmon fillets'), ['fish']);
});

test('guesses the meal', () => {
  assert.deepEqual(guessSlots({ title: 'Blueberry pancakes' }), ['breakfast']);
  assert.deepEqual(guessSlots({ title: 'Lentil soup' }), ['lunch', 'dinner']);
  assert.deepEqual(guessSlots({ title: 'Oat cookies', category: 'Dessert' }), ['snack']);
  assert.deepEqual(guessSlots({ title: 'Pasta with tomato sauce', category: 'Main course' }), ['dinner']);
});

test('reads pages without recipe data, and marks them as a guess', () => {
  const page = '<title>Site</title><nav>Ingredients</nav><h1>Bean Soup Recipe</h1><h2>Ingredients</h2><ul><li>1 can white beans</li><li>2 cups stock</li></ul><h2>Method</h2><ol><li>Simmer it all for 20 minutes.</li></ol><footer>2 offers</footer>';
  const draft = simplify(fromHtml(page, 'https://example.com/a'));
  assert.equal(draft.guessed, true);
  assert.equal(draft.title, 'Bean Soup');
  assert.deepEqual(draft.ingredients, ['1 can white beans', '2 cups stock']);
  assert.deepEqual(draft.steps, ['Simmer it all for 20 minutes.']);
});

test('reads amounts such as a pinch or a heaped spoon', () => {
  const read = (l) => { const p = parseIngredient(l); return [p.quantity, p.unit, p.food?.name]; };
  assert.deepEqual(read('Pinch cayenne pepper'), [1, 'pinch', 'red pepper flake']);
  assert.deepEqual(read('1 heaped tsp chilli powder'), [1, 'tsp', 'chili powder']);
  assert.deepEqual(read('large handful of parsley leaves'), [1, 'handful', 'parsley']);
});

test('never cuts a clause that holds an instruction, a time or a doneness check', () => {
  for (const s of ['Simmer gently, which will take 10 minutes.', 'Stir so that it thickens, then add the pasta.', 'While stirring, add the milk.', 'Fry the chicken, making sure it is cooked through.', 'The chicken should no longer be pink.', 'This will take about 20 minutes.', 'Remember to remove the bay leaf.', 'Capsicum: Cut into strips.', 'Freeze until firm.'])
    assert.deepEqual(simpleSteps(['Heat the pan.', s]).steps, ['Heat the pan.', s]);
});

test('copes with nested brackets and plain stock', () => {
  assert.deepEqual(simpleIngredients(['4 cucumbers (, sliced (Note 1))', '1/2 red pepper (, chopped)', '1/4 tsp salt ((or 1/2 tsp Kosher salt))', '1 handful cilantro (optional, $0.10)', '4 cucumbers ((Note 1))']),
    ['4 cucumbers, sliced', '1/2 red pepper, chopped', '1/4 tsp salt (or 1/2 tsp Kosher salt)', '1 handful cilantro, optional', '4 cucumbers']);
  assert.ok(!guessTags({ title: 'x', ingredients: ['1 onion', '2 cups stock'], steps: [] }).includes('vegan'));
});
