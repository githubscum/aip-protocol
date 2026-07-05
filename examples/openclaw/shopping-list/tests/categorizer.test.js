// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorize } from '../src/categorizer.js';

test('categorize: known dairy items go to dairy with confidence 1.0', () => {
  for (const item of ['milk', 'yogurt', 'eggs', 'egg', 'butter', 'cheese']) {
    const { category, confidence } = categorize(item);
    assert.equal(category, 'dairy', `${item} should be dairy`);
    assert.equal(confidence, 1.0);
  }
});

test('categorize: known produce items go to produce with confidence 1.0', () => {
  for (const item of ['kale', 'spinach', 'tomato', 'tomatoes', 'apple', 'apples']) {
    const { category, confidence } = categorize(item);
    assert.equal(category, 'produce', `${item} should be produce`);
    assert.equal(confidence, 1.0);
  }
});

test('categorize: bakery items go to bakery', () => {
  for (const item of ['bread', 'loaf', 'bagel', 'muffin']) {
    const { category, confidence } = categorize(item);
    assert.equal(category, 'bakery');
    assert.equal(confidence, 1.0);
  }
});

test('categorize: unknown items return unassigned with confidence 0.0', () => {
  const out = categorize('unobtanium');
  assert.equal(out.category, 'unassigned');
  assert.equal(out.confidence, 0.0);
});
