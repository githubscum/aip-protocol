// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extract, detectDrop, normalize } from '../src/extractor.js';

test('extract: clear "need" intent yields the item', () => {
  const out = extract('we need milk');
  assert.equal(out.length, 1);
  assert.equal(out[0].item, 'milk');
  assert.equal(out[0].matchKind, 'substring');
});

test('extract: "grab" intent works the same way', () => {
  const out = extract('grab more eggs');
  assert.equal(out.length, 1);
  assert.equal(out[0].item, 'more eggs');
});

test('extract: "add" intent picks the noun phrase', () => {
  const out = extract('add eggs to the list');
  assert.equal(out.length, 1);
  assert.equal(out[0].item, 'eggs to the list');
});

test('extract: "low on" intent works', () => {
  const out = extract('eggs again, low on eggs');
  // The extractor takes the first verb it finds; "low on" is in the
  // list so it should match the second clause.
  assert.equal(out.length, 1);
  assert.equal(out[0].item, 'eggs');
});

test('extract: drop patterns return no candidates', () => {
  const out1 = extract("we don't need milk we have some");
  assert.equal(out1.length, 0);
  const out2 = extract('we have some');
  assert.equal(out2.length, 0);
});

test('extract: ambiguous message returns no candidates', () => {
  const out = extract('the milk thing is fine');
  assert.equal(out.length, 0);
});

test('extract: "scratch that" returns no candidates', () => {
  const out = extract('actually we do need milk, scratch that');
  assert.equal(out.length, 0);
});

test('detectDrop: identifies a noun being cancelled', () => {
  const drop = detectDrop("we don't need milk we have some");
  assert.equal(drop, 'milk');
});

test('detectDrop: identifies a re-add via "scratch that"', () => {
  const drop = detectDrop('actually we do need milk, scratch that');
  assert.equal(drop, 'milk');
});

test('normalize: lowercases, trims punctuation, collapses whitespace', () => {
  assert.equal(normalize('  Milk.  '), 'milk');
  assert.equal(normalize('EGGS!!!'), 'eggs');
  assert.equal(normalize('a   loaf   of   bread'), 'a loaf of bread');
});
