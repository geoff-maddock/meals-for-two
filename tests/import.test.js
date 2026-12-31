import test from 'node:test';
import assert from 'node:assert/strict';
import { fromHtml, fromText, minutesFrom } from '../src/import.js';

test('reads a recipe out of a page', () => {
  const data = { '@graph': [{ '@type': 'WebPage' }, { '@type': ['Recipe'], name: 'Bean &amp; Kale Soup', recipeYield: ['4', '4 servings'], prepTime: 'PT10M', cookTime: 'PT1H5M',
    recipeIngredient: ['1 can white beans', '<b>1 bunch</b> kale'], recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ '@type': 'HowToStep', text: 'Simmer.' }] }, 'Serve.'],
    nutrition: { calories: '310 kcal', proteinContent: '14 g' } }] };
  const r = fromHtml(`<html><script type="application/ld+json">{bad</script><script type="application/ld+json">${JSON.stringify(data)}</script>`, 'https://example.com/soup');
  assert.equal(r.title, 'Bean & Kale Soup');
  assert.equal(r.servings, 4);
  assert.equal(r.minutes, 75);
  assert.deepEqual(r.ingredients, ['1 can white beans', '1 bunch kale']);
  assert.deepEqual(r.steps, ['Simmer.', 'Serve.']);
  assert.equal(r.nutrition.kcal, 310);
});

test('a page with no recipe gives nothing', () => assert.equal(fromHtml('<p>Hello</p>', 'https://example.com'), null));

test('reads pasted text with headings and page clutter', () => {
  const r = fromText(`Lemon Lentils\nBy Someone\nTotal Time\n55 minutes\nAdvertisement\nIngredients\nYield: 3 servings\n\n* 1 cup lentils\n* 1 lemon\nPreparation\n1. Step 1\nBoil the lentils.\n2. Step 2\nAdd lemon.\nTips\n* Freeze it.`);
  assert.equal(r.title, 'Lemon Lentils');
  assert.equal(r.minutes, 55);
  assert.equal(r.servings, 3);
  assert.deepEqual(r.ingredients, ['1 cup lentils', '1 lemon']);
  assert.deepEqual(r.steps, ['Boil the lentils.', 'Add lemon.']);
});

test('reads pasted text without headings', () => {
  const r = fromText('Toast\n2 slices bread\n1 tbsp butter\nToast the bread.\nButter it.');
  assert.deepEqual(r.ingredients, ['2 slices bread', '1 tbsp butter']);
  assert.deepEqual(r.steps, ['Toast the bread.', 'Butter it.']);
});

test('reads durations', () => { assert.equal(minutesFrom('PT1H30M'), 90); assert.equal(minutesFrom('soon'), null); });
