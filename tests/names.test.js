import test from 'node:test';
import assert from 'node:assert/strict';
import { FOODS, findFood, listName } from '../src/foods.js';

test('names shown on the list lead back to the same food', () => {
  for (const { name } of FOODS) assert.equal(findFood(listName(name))?.name, name, listName(name));
});
