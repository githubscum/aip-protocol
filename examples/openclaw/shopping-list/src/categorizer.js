// SPDX-License-Identifier: Apache-2.0

/**
 * @file categorizer.js
 * @description Stage 3 of the shopping-list pipeline. Pure function:
 * given an item, return the aisle category and a self-assessed
 * confidence. The lookup table is intentionally small — a real
 * deployment would use a better classifier.
 */

const VERSION = '0.1.0';

// Canonical lookup. Keyed by normalized item name. Misses go to
// 'unassigned' with confidence 0.0.
const TABLE = {
  // dairy
  'milk':           'dairy',
  'yogurt':         'dairy',
  'butter':         'dairy',
  'cheese':         'dairy',
  'cream':          'dairy',
  'eggs':           'dairy',
  'egg':            'dairy',
  // produce
  'kale':           'produce',
  'spinach':        'produce',
  'lettuce':        'produce',
  'tomato':         'produce',
  'tomatoes':       'produce',
  'onion':          'produce',
  'onions':         'produce',
  'apple':          'produce',
  'apples':         'produce',
  'banana':         'produce',
  'bananas':        'produce',
  'lemon':          'produce',
  'lemons':         'produce',
  // bakery
  'bread':          'bakery',
  'loaf':           'bakery',
  'loaf of bread':  'bakery',
  'bagel':          'bakery',
  'bagels':         'bakery',
  'muffin':         'bakery',
  'muffins':        'bakery',
  // pantry
  'rice':           'pantry',
  'pasta':          'pantry',
  'flour':          'pantry',
  'sugar':          'pantry',
  'oil':            'pantry',
  'olive oil':      'pantry',
  'salt':           'pantry',
  'pepper':         'pantry',
  // frozen
  'ice cream':      'frozen',
  'frozen pizza':   'frozen',
  'frozen berries': 'frozen',
  // beverages
  'coffee':         'beverages',
  'tea':            'beverages',
  'juice':          'beverages',
  'water':          'beverages',
  'soda':           'beverages',
};

import { normalize } from './extractor.js';

/**
 * @param {string} item
 * @returns {{category: string, confidence: number, classifierVersion: string}}
 */
export function categorize(item) {
  const norm = normalize(item);
  // Try the exact normalized lookup, then a couple of light variants
  // ("a loaf of bread" -> "loaf of bread" already handled; "tomatoes"
  // -> "tomato" by trailing-s).
  let category = TABLE[norm];
  if (!category) {
    const singular = norm.endsWith('s') && norm.length > 3 ? norm.slice(0, -1) : norm;
    category = TABLE[singular];
  }
  if (category) {
    return { category, confidence: 1.0, classifierVersion: VERSION };
  }
  return { category: 'unassigned', confidence: 0.0, classifierVersion: VERSION };
}

export default { categorize, VERSION, TABLE };
