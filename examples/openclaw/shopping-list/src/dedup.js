// SPDX-License-Identifier: Apache-2.0

/**
 * @file dedup.js
 * @description Stage 2 of the shopping-list pipeline. Pure function:
 * given a candidate item and the set of items already on the list,
 * decide whether the candidate is new, a merge-target, or a
 * case-insensitive duplicate to drop.
 *
 * Returns a decision object the audit entry can record. The decision
 * is what makes the diary interesting — "where did 'eggs' come from
 * and how did it relate to the prior 'egg' that was already on the
 * list?"
 */

import { normalize } from './extractor.js';

const VERSION = '0.1.0';

/**
 * Strip a single trailing 's' for plural normalization. "eggs" -> "egg".
 * Does NOT handle irregular plurals; "loaves" stays "loaves". Good
 * enough for a demo.
 */
function singularize(word) {
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) {
    return word.slice(0, -1);
  }
  return word;
}

/**
 * @typedef {Object} DedupDecision
 * @property {"kept" | "merged" | "dropped"} action
 * @property {string|null} mergedWith   the canonical item name (when action is "merged")
 * @property {string}      dedupRuleVersion
 */

/**
 * @param {string} candidate
 * @param {string[]} existingItems  the items already on the list (canonical strings)
 * @returns {DedupDecision}
 */
export function dedupe(candidate, existingItems) {
  const norm = normalize(candidate);
  if (!norm) {
    return { action: 'dropped', mergedWith: null, dedupRuleVersion: VERSION, reason: 'empty' };
  }

  // 1. Case-insensitive exact match → drop (true duplicate).
  for (const existing of existingItems) {
    if (normalize(existing) === norm) {
      return { action: 'dropped', mergedWith: existing, dedupRuleVersion: VERSION, reason: 'ci-exact' };
    }
  }

  // 2. Trim trailing 's' and match → merge (singular vs plural).
  const normSingular = singularize(norm);
  for (const existing of existingItems) {
    if (singularize(normalize(existing)) === normSingular && norm !== normalize(existing)) {
      return { action: 'merged', mergedWith: existing, dedupRuleVersion: VERSION, reason: 'plural-stem' };
    }
  }

  // 3. No match → kept.
  return { action: 'kept', mergedWith: null, dedupRuleVersion: VERSION, reason: 'new' };
}

export default { dedupe, VERSION };
