// SPDX-License-Identifier: Apache-2.0

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupe } from '../src/dedup.js';

test('dedupe: brand-new item is kept', () => {
  const out = dedupe('milk', []);
  assert.equal(out.action, 'kept');
  assert.equal(out.mergedWith, null);
});

test('dedupe: case-insensitive exact match is dropped', () => {
  const out = dedupe('MILK', ['milk']);
  assert.equal(out.action, 'dropped');
  assert.equal(out.mergedWith, 'milk');
});

test('dedupe: singular vs plural stem is merged', () => {
  const out = dedupe('eggs', ['egg']);
  assert.equal(out.action, 'merged');
  assert.equal(out.mergedWith, 'egg');
});

test('dedupe: plural vs singular stem is merged (other direction)', () => {
  const out = dedupe('egg', ['eggs']);
  assert.equal(out.action, 'merged');
  assert.equal(out.mergedWith, 'eggs');
});

test('dedupe: similar-but-distinct items are NOT merged', () => {
  const out = dedupe('milk', ['milkshake']);
  assert.equal(out.action, 'kept');
});

test('dedupe: empty candidate is dropped', () => {
  const out = dedupe('', ['milk']);
  assert.equal(out.action, 'dropped');
});
