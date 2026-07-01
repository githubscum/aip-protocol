#!/usr/bin/env node
/**
 * @file smoke.mjs
 * @description End-to-end smoke test for the @aip-protocol/aip package.
 *
 * Verifies that the AIP module's seam is intact, the tests pass, the
 * brand-neutrality contract holds, and the public API surface matches
 * what host applications depend on.
 *
 * Run:   npm run smoke
 *
 * Exit codes:
 *   0 — all checks passed
 *   1 — at least one check failed
 *
 * @module scripts/smoke
 * @author AIP Protocol contributors
 * @version 0.1.0
 */

import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const INDEX_URL = pathToFileURL(resolve(PKG_ROOT, 'src/index.js')).href;

const results = [];
let indent = '  ';

const colors = {
  pass:  '\x1b[32m',
  fail:  '\x1b[31m',
  warn:  '\x1b[33m',
  info:  '\x1b[36m',
  dim:   '\x1b[90m',
  reset: '\x1b[0m',
};

function group(name) {
  console.log(`\n${indent}${colors.info}▸ ${name}${colors.reset}`);
  indent = '    ';
}
function endGroup() { indent = '  '; }

async function check(label, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    console.log(`${indent}${colors.pass}✓${colors.reset} ${label} ${colors.dim}(${ms}ms)${colors.reset}`);
    results.push({ label, pass: true, ms });
  } catch (err) {
    const ms = Date.now() - start;
    console.log(`${indent}${colors.fail}✗${colors.reset} ${label} ${colors.dim}(${ms}ms)${colors.reset}`);
    console.log(`${indent}  ${colors.fail}${err.message}${colors.reset}`);
    results.push({ label, pass: false, ms, error: err.message });
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ──────────────────────────────────────────────────────────────────────────
// CHECK 1: brand-neutrality
// ──────────────────────────────────────────────────────────────────────────

console.log(`${colors.info}@aip-protocol/aip smoke test${colors.reset}`);
console.log(`${colors.dim}package: ${PKG_ROOT}${colors.reset}`);

group('1. brand-neutrality');
await check('src/ has no host-specific strings', () => {
  const r = spawnSync('node', ['scripts/brand-neutrality.mjs'], { cwd: PKG_ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stdout + r.stderr);
});
endGroup();

// ──────────────────────────────────────────────────────────────────────────
// CHECK 2: handshake test
// ──────────────────────────────────────────────────────────────────────────

group('2. handshake test (capability intersection)');
await check('handshake.test.js passes 4/4', () => {
  const r = spawnSync('node', [
    '--test', '--test-force-exit', 'tests/handshake.test.js',
  ], { cwd: PKG_ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stdout + r.stderr);
  if (!/pass 4/.test(r.stdout)) throw new Error(`expected 'pass 4' in:\n${r.stdout}`);
});
endGroup();

// ──────────────────────────────────────────────────────────────────────────
// CHECK 3: attestation test
// ──────────────────────────────────────────────────────────────────────────

group('3. attestation test (ZK verifier)');
await check('attestation.test.js passes 6/6', () => {
  const r = spawnSync('node', [
    '--test', '--test-force-exit', 'tests/attestation.test.js',
  ], { cwd: PKG_ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stdout + r.stderr);
  if (!/pass 6/.test(r.stdout)) throw new Error(`expected 'pass 6' in:\n${r.stdout}`);
});
endGroup();

// ──────────────────────────────────────────────────────────────────────────
// CHECK 4: public API surface (the barrel re-exports what hosts need)
// ──────────────────────────────────────────────────────────────────────────

group('4. public API surface');
await check('index.js exports AIP_VERSION', async () => {
  const m = await import(INDEX_URL);
  assert(m.AIP_VERSION, 'AIP_VERSION missing from barrel');
});
await check('index.js exports MESSAGE_TYPES, AUDIT_EVENT_TYPES, AIP_ERROR_CODES', async () => {
  const m = await import(INDEX_URL);
  assert(m.MESSAGE_TYPES,    'MESSAGE_TYPES missing');
  assert(m.AUDIT_EVENT_TYPES, 'AUDIT_EVENT_TYPES missing');
  assert(m.AIP_ERROR_CODES,   'AIP_ERROR_CODES missing');
});
await check('index.js exports createMessageEnvelope, verifyMessageEnvelope', async () => {
  const m = await import(INDEX_URL);
  assert(typeof m.createMessageEnvelope   === 'function', 'createMessageEnvelope missing');
  assert(typeof m.verifyMessageEnvelope   === 'function', 'verifyMessageEnvelope missing');
});
await check('index.js exports writeAuditEntry, verifyChain', async () => {
  const m = await import(INDEX_URL);
  assert(typeof m.writeAuditEntry === 'function', 'writeAuditEntry missing');
  assert(typeof m.verifyChain     === 'function', 'verifyChain missing');
});
await check('index.js exports HandshakeStateMachine, generatePrincipalProof', async () => {
  const m = await import(INDEX_URL);
  assert(typeof m.HandshakeStateMachine === 'function', 'HandshakeStateMachine missing');
  assert(typeof m.generatePrincipalProof === 'function', 'generatePrincipalProof missing');
});
await check('index.js exports OPALRunner, OPAL_PHASES', async () => {
  const m = await import(INDEX_URL);
  assert(typeof m.OPALRunner === 'function', 'OPALRunner missing');
  assert(m.OPAL_PHASES, 'OPAL_PHASES missing');
});
await check('index.js exports attest, verify_principal_attestation, setCircuitsDir', async () => {
  const m = await import(INDEX_URL);
  assert(typeof m.attest                      === 'function', 'attest missing');
  assert(typeof m.verify_principal_attestation === 'function', 'verify_principal_attestation missing');
  assert(typeof m.setCircuitsDir              === 'function', 'setCircuitsDir missing');
});
await check('index.js exports setDIDProvider, getDIDProvider, setDataStore, getDataStore', async () => {
  const m = await import(INDEX_URL);
  assert(typeof m.setDIDProvider === 'function', 'setDIDProvider missing');
  assert(typeof m.getDIDProvider === 'function', 'getDIDProvider missing');
  assert(typeof m.setDataStore   === 'function', 'setDataStore missing');
  assert(typeof m.getDataStore   === 'function', 'getDataStore missing');
});
endGroup();

// ──────────────────────────────────────────────────────────────────────────
// CHECK 5: circuits present
// ──────────────────────────────────────────────────────────────────────────

group('5. circuit artifacts');
await check('circuits/aip-attest-v1.wasm present', async () => {
  const fs = await import('node:fs');
  const s = fs.statSync(resolve(PKG_ROOT, 'circuits/aip-attest-v1.wasm'));
  assert(s.size > 100_000, `wasm seems too small: ${s.size} bytes`);
});
await check('circuits/aip-attest-v1.zkey present', async () => {
  const fs = await import('node:fs');
  const s = fs.statSync(resolve(PKG_ROOT, 'circuits/aip-attest-v1.zkey'));
  assert(s.size > 100_000, `zkey seems too small: ${s.size} bytes`);
});
await check('circuits/aip-attest-v1.verification_key.json present', async () => {
  const fs = await import('node:fs');
  const s = fs.statSync(resolve(PKG_ROOT, 'circuits/aip-attest-v1.verification_key.json'));
  assert(s.size > 100, `vkey seems too small: ${s.size} bytes`);
});
endGroup();

// ──────────────────────────────────────────────────────────────────────────
// SUMMARY
// ──────────────────────────────────────────────────────────────────────────

const passed = results.filter(r => r.pass).length;
const failed = results.filter(r => !r.pass).length;
const totalMs = results.reduce((s, r) => s + r.ms, 0);

console.log('\n' + '─'.repeat(60));
if (failed === 0) {
  console.log(`${colors.pass}✓ ${passed}/${results.length} checks passed${colors.reset} ${colors.dim}(${totalMs}ms)${colors.reset}`);
  process.exit(0);
} else {
  console.log(`${colors.fail}✗ ${failed} of ${results.length} checks failed${colors.reset} ${colors.dim}(${totalMs}ms)${colors.reset}`);
  process.exit(1);
}
