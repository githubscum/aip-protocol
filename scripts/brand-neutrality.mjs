#!/usr/bin/env node
/**
 * @file brand-neutrality.mjs
 * @description Verify the AIP module source has zero references to
 * products/branding from the host it was extracted from. Mirrors the
 * PSP-side smoke check (group 5) so both repos enforce the same
 * contract.
 *
 * Patterns checked:
 *   - \bike\b        (lowercase, word-bounded — the spec id IKE-SPEC-* and
 *                     brand names like IkeOS or IkeAnalytics)
 *   - \bisaac\b      (founder / author name)
 *   - aipBindings    (host-side wrapper that the AIP module never imports)
 *   - ikeos          (host OS name)
 *   - psp            (host product name)
 *   - process.env.PSP_  (host-prefixed env vars)
 *
 * Exits 0 if clean, 1 if any match found.
 *
 * Run:   node scripts/brand-neutrality.mjs
 *
 * @module scripts/brand-neutrality
 * @author AIP Protocol contributors
 * @version 0.1.0
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = resolve(__dirname, '..', 'src');

const FORBIDDEN = [
  { pattern: /\bike\b/,           name: 'lowercase ike' },
  { pattern: /\bisaac\b/,         name: 'author name isaac' },
  { pattern: /aipBindings/i,      name: 'aipBindings wrapper' },
  { pattern: /ikeos/i,            name: 'host OS name' },
  { pattern: /\bpsp\b/,           name: 'host product psp' },
  { pattern: /process\.env\.PSP_/, name: 'host env-var prefix' },
];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const s = statSync(p);
    if (s.isDirectory()) out.push(...walk(p));
    else if (entry.endsWith('.js')) out.push(p);
  }
  return out;
}

const files = walk(SRC_DIR);
const findings = [];

for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const { pattern, name } of FORBIDDEN) {
    // The error message in agentDid.js says "host-prefixed env vars" or
    // similar — we exclude any line that *describes* the policy rather
    // than violates it. This matches the PSP smoke check 5 carve-out.
    const matches = text.matchAll(new RegExp(pattern.source, pattern.flags + 'g'));
    for (const m of matches) {
      const lineStart = text.lastIndexOf('\n', m.index) + 1;
      const lineEnd = text.indexOf('\n', m.index);
      const line = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
      // Skip the documented "host-prefixed env vars" exception
      if (/host-prefixed env/.test(line)) continue;
      findings.push({ file: f, line, pattern: name, match: m[0] });
    }
  }
}

if (findings.length === 0) {
  console.log(`✓ brand-neutrality: ${files.length} files clean`);
  process.exit(0);
}

console.error(`✗ brand-neutrality: ${findings.length} violation(s) across ${files.length} files`);
for (const f of findings) {
  console.error(`  ${f.file.replace(SRC_DIR, 'src')}: ${f.match} (${f.pattern})`);
  console.error(`    ${f.line.trim()}`);
}
process.exit(1);
