// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file canonicalJson.js
 * @description RFC 8785 JSON Canonicalization Scheme (JCS) implementation.
 * Produces a deterministic byte-for-byte JSON serialization for use as the
 * Ed25519 signature input per AIP v1.0 §9.3. Object keys are sorted recursively
 * at every depth; insignificant whitespace is removed; number formatting follows
 * ECMAScript rules; Unicode escapes are normalized as specified in RFC 8785.
 *
 * Hand-rolled (no external deps) per AIP §12.3 "Zero native dependencies."
 *
 * Reference: RFC 8785 — "JSON Canonicalization Scheme" (October 2020)
 *
 * @module aip/canonicalJson
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

/**
 * Canonicalize a JSON-serializable value into RFC 8785 JCS byte string.
 *
 * @param {*} value - Any JSON-serializable value
 * @returns {string} Canonical JSON string
 */
export function canonicalize(value) {
  return stringify(value);
}

// ──────────────────────────────────────────────────────────────────────────
// Internal: dispatch by JS type
// ──────────────────────────────────────────────────────────────────────────
function stringify(value) {
  if (value === null) return 'null';

  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number')  return formatNumber(value);
  if (t === 'string')  return formatString(value);
  if (t === 'bigint')  throw new TypeError('BigInt not allowed in JCS canonicalization');
  if (t === 'undefined') return 'null'; // RFC 8785: omitted from objects, serialized as null in arrays

  if (Array.isArray(value)) {
    const items = value.map(v => {
      // RFC 8785 §3.2.2: Array elements are recursively stringified; null when undefined
      if (v === undefined) return 'null';
      return stringify(v);
    });
    return '[' + items.join(',') + ']';
  }

  if (t === 'object') {
    // Skip prototype/symbol keys; only own enumerable string keys participate
    const keys = Object.keys(value)
      .filter(k => value[k] !== undefined) // RFC 8785 §3.2.3: undefined-valued members are omitted
      .sort();                              // Lexicographic byte-order sort

    const members = keys.map(k => formatString(k) + ':' + stringify(value[k]));
    return '{' + members.join(',') + '}';
  }

  throw new TypeError(`Cannot canonicalize value of type ${t}`);
}

// ──────────────────────────────────────────────────────────────────────────
// Internal: JSON number → canonical string
// Per RFC 8785 §3.2.2.3
// ──────────────────────────────────────────────────────────────────────────
function formatNumber(n) {
  if (Number.isNaN(n))  throw new TypeError('NaN is not allowed in JCS');
  if (n === Infinity)   throw new TypeError('Infinity is not allowed in JCS');
  if (n === -Infinity)  throw new TypeError('-Infinity is not allowed in JCS');

  // JSON.parse(JSON.stringify(n)) round-trip is RFC 8259 / ECMAScript-safe
  return JSON.stringify(n);
}

// ──────────────────────────────────────────────────────────────────────────
// Internal: JSON string → canonical string (with proper escaping)
// Per RFC 8785 §3.2.2.2
// ──────────────────────────────────────────────────────────────────────────
function formatString(s) {
  let escaped = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);

    // Escape required characters per RFC 8785 (subset of RFC 8259)
    switch (c) {
      case 0x08: escaped += '\\b'; break;  // \b
      case 0x09: escaped += '\\t'; break;  // \t
      case 0x0A: escaped += '\\n'; break;  // \n
      case 0x0C: escaped += '\\f'; break;  // \f
      case 0x0D: escaped += '\\r'; break;  // \r
      case 0x22: escaped += '\\"'; break;  // "
      case 0x5C: escaped += '\\\\'; break; // \\
      default:
        if (c < 0x20) {
          // Control characters → \u00XX
          escaped += '\\u' + c.toString(16).padStart(4, '0');
        } else if (c >= 0x80) {
          // Non-ASCII: pass through as UTF-8 (RFC 8785 allows native UTF-8);
          // surrogate pairs are encoded as single code points by JavaScript
          // string iteration, which is what we want here.
          escaped += s[i];
          // Handle surrogate pair (rare; hand-rolled for completeness)
          if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
            const low = s.charCodeAt(i + 1);
            if (low >= 0xDC00 && low <= 0xDFFF) {
              escaped += s[i + 1];
              i++;
            }
          }
        } else {
          escaped += s[i];
        }
    }
  }
  escaped += '"';
  return escaped;
}

export default canonicalize;
