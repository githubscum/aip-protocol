// SPDX-License-Identifier: Apache-2.0

/**
 * @file extractor.js
 * @description Stage 1 of the shopping-list pipeline. Pure function:
 * given a chat message text, return zero or more candidate shopping items.
 *
 * Intentionally simple. The point of the example is the audit log shape,
 * not the NLP. A 5-line regex is enough. A real deployment would use a
 * better classifier.
 *
 * The extractor returns objects (not bare strings) so the audit entry
 * can record the match kind — substring vs. fuzzy — which is part of
 * the receipts the user can replay later.
 */

/**
 * @typedef {Object} CandidateItem
 * @property {string} item          the normalized candidate (e.g. "milk")
 * @property {string} matchKind     "exact" | "substring" | "fuzzy"
 * @property {string} extractorVersion
 */

// Verbs that introduce a shopping intent. Match is case-insensitive.
const INTENT_VERBS = ['need', 'needs', 'get', 'gets', 'grab', 'grabs',
                      'pick up', 'picks up', 'add', 'adds', 'forgot',
                      'out of', 'low on', 'running low on'];

// Bounded "no" forms that explicitly drop a candidate. Each must
// be a negative-intent marker: a "don't", a "we have some", a
// "never mind", or a "scratch that". The patterns deliberately do
// NOT match plain "we need" — that's an add, not a drop.
const DROP_PATTERNS = [
  /\bdon'?t\s+(?:need|get|grab|add|forget)\b/i,
  /\bwe\s+have\s+(?:some|enough)\b/i,
  /\bnever\s*mind\b/i,
  /\bscratch\s+that\b/i,
];

const VERSION = '0.1.0';

/**
 * Determine whether the message is an explicit drop / cancellation
 * of a previously-mentioned item. Returns the dropped item if found,
 * or null.
 *
 * @param {string} text
 * @returns {string|null}
 */
export function detectDrop(text) {
  // 1. "scratch that" or "never mind" — look for the noun preceding
  //    the cancellation marker.
  if (/\bnever\s*mind\b/i.test(text) || /\bscratch\s+that\b/i.test(text)) {
    // "actually we do need milk, scratch that" → "milk"
    // Strip everything before and including the verb "need" / "get" etc.
    const m = text.match(/(?:need|get|grab|add|for)\s+([^,]+?)\s*,?\s*(?:never\s*mind|scratch\s+that)/i);
    if (m) return normalize(m[1]);
  }

  // 2. "we don't need milk" — capture the noun after the negative verb.
  const dropMatch = text.match(
    /\b(?:we\s+)?don'?t\s+(?:need|get|grab|add)\s+(?:to\s+)?(?:get\s+|grab\s+)?([\w][\w\s]*?)(?:\s+we\b|\s+now\b|\s+today\b|\s+anymore\b|[.!?]|$)/i
  );
  if (dropMatch) {
    return normalize(dropMatch[1]);
  }

  // 3. "we have some milk" — the milk is the item we're NOT adding.
  if (/\bwe\s+have\s+(?:some|enough)\b/i.test(text)) {
    const m = text.match(/\bwe\s+have\s+(?:some|enough)\s+([\w][\w\s]*?)(?:\s+we\b|\s+now\b|[.!?]|$)/i);
    if (m) return normalize(m[1]);
  }

  return null;
}

/**
 * Normalize a candidate phrase: lowercase, strip leading/trailing
 * punctuation (commas, periods, semicolons, colons, exclamations,
 * question marks), collapse whitespace. Does NOT stem — "eggs" and
 * "egg" stay distinct so the dedup stage can do the work.
 */
export function normalize(phrase) {
  return phrase
    .toLowerCase()
    .replace(/^[\s,.;:!?]+|[\s,.;:!?]+$/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Extract candidate items from a chat message. Returns an empty
 * array if the message is a drop, an ambiguous non-shopping
 * message, or contains no intent verb.
 *
 * @param {string} text
 * @returns {CandidateItem[]}
 */
export function extract(text) {
  if (!text || typeof text !== 'string') return [];

  // If the whole message is a drop / cancellation, return no candidates.
  // The bridge handles the drop explicitly via detectDrop().
  for (const re of DROP_PATTERNS) {
    if (re.test(text)) return [];
  }

  // Walk the text looking for an intent verb followed by a noun phrase.
  // A noun phrase here is "one or more words, possibly with 'of' or 'a'".
  const candidates = [];
  const lower = text.toLowerCase();
  for (const verb of INTENT_VERBS) {
    const idx = lower.indexOf(verb);
    if (idx === -1) continue;
    const after = text.slice(idx + verb.length).replace(/^[\s,]+/, '');
    // Take up to the first sentence boundary or 6 words, whichever comes first.
    const phrase = after.split(/[.!?\n]/)[0].split(/\s+/).slice(0, 6).join(' ').trim();
    if (!phrase) continue;
    const cleaned = normalize(phrase);
    if (cleaned.length === 0) continue;
    // Skip if the "candidate" is just a stopword fragment.
    if (/^(?:it|that|this|some|any)$/.test(cleaned)) continue;
    candidates.push({
      item: cleaned,
      matchKind: 'substring',
      extractorVersion: VERSION,
    });
    // Only the first intent verb per message — the demo fixture is
    // single-intent; a real extractor would loop.
    break;
  }
  return candidates;
}

export default { extract, detectDrop, normalize, VERSION };
