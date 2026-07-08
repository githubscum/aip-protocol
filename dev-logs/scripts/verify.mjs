#!/usr/bin/env node
/**
 * @file verify.mjs
 * @description Verify the chain integrity of a dev log (or both).
 *
 * Usage:
 *   node dev-logs/scripts/verify.mjs [public|private|both]
 *
 * For each log, this walks every entry in the session's JSONL file,
 * recomputes each `entryHash`, verifies it matches the prior entry's
 * reference, and verifies the Ed25519 signature against the public
 * key in keys/PUBLIC-AIP-DID.json.
 *
 * A green output means: every entry is signed by the dev-logs agent,
 * every chain link points to the prior entry's hash, and no entry
 * has been altered since it was written.
 *
 * @module dev-logs/scripts/verify
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, verify as edVerify, createPublicKey } from 'node:crypto';
import { canonicalize } from '../../src/canonicalJson.js';
import { createHash as _ch } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEV_LOGS = resolve(__dirname, '..');
const KEYS_DIR = resolve(DEV_LOGS, 'keys');
const PUBLIC_SESSIONS = resolve(DEV_LOGS, 'public', 'sessions');
const PRIVATE_SESSIONS = resolve(DEV_LOGS, 'private', 'sessions');
const PUBLIC_PATH = resolve(KEYS_DIR, 'PUBLIC-AIP-DID.json');

const SESSION_BY_LOG = {
  public: 'aip-protocol-timeline',
  private: 'aip-development-private',
};
const SESSIONS_DIR_BY_LOG = {
  public: PUBLIC_SESSIONS,
  private: PRIVATE_SESSIONS,
};

const c = {
  pass: '\x1b[32m',
  fail: '\x1b[31m',
  warn: '\x1b[33m',
  info: '\x1b[36m',
  dim:  '\x1b[90m',
  reset: '\x1b[0x0m',
};

function readSession(logName) {
  const sessionId = SESSION_BY_LOG[logName];
  const sessionFile = resolve(SESSIONS_DIR_BY_LOG[logName], `${sessionId}.jsonl`);
  if (!existsSync(sessionFile)) {
    return { sessionId, sessionFile, entries: null };
  }
  const text = readFileSync(sessionFile, 'utf8');
  const entries = text
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));
  return { sessionId, sessionFile, entries };
}

function buildPublicKeyObject(publicDid) {
  const rawPub = Buffer.from(publicDid.controller.publicKeyMultibase.slice(1), 'base64url').subarray(2);
  // rawPub should be 32 bytes
  if (rawPub.length !== 32) {
    throw new Error(`[verify] Unexpected public key length: ${rawPub.length}`);
  }
  // Build a JWK and a PublicKey object
  const jwk = {
    kty: 'OKP',
    crv: 'Ed25519',
    x: rawPub.toString('base64url'),
  };
  return createPublicKey({ key: jwk, format: 'jwk' });
}

function entryHash(entry) {
  // Per spec §10.1: entryHash is the SHA-256 of the canonical JSON
  // of the entry body *without* the signature and entryHash fields.
  const { signature, entryHash: _self, ...body } = entry;
  return createHash('sha256').update(canonicalize(body)).digest('hex');
}

function verifyLog(logName, publicDid) {
  console.log('');
  console.log(`${c.info}━━━ ${logName.toUpperCase()} LOG ━━━${c.reset}`);
  const { sessionId, sessionFile, entries } = readSession(logName);
  console.log(`[${logName}] session: ${sessionId}`);
  console.log(`[${logName}] file:    ${sessionFile}`);
  if (entries === null) {
    console.log(`${c.warn}[${logName}] No session file found. Run init-logs.mjs first.${c.reset}`);
    return { ok: false, entries: 0 };
  }
  console.log(`[${logName}] entries: ${entries.length}`);

  if (entries.length === 0) {
    console.log(`${c.warn}[${logName}] Empty log.${c.reset}`);
    return { ok: true, entries: 0 };
  }

  const pubKeyObj = buildPublicKeyObject(publicDid);
  let prevHash = null;
  let ok = true;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const { entryId, eventType, entryHash: stored, previousHash, signature, actorAgentType } = e;

    // 1. Check chain anchor
    if ((previousHash ?? null) !== prevHash) {
      console.log(`  ${c.fail}✗ [${i}] ${entryId} (${eventType}) — previousHash mismatch`);
      console.log(`        expected: ${prevHash}`);
      console.log(`        got:      ${previousHash}`);
      ok = false;
      continue;
    }

    // 2. Check entryHash
    const recomputed = entryHash(e);
    if (recomputed !== stored) {
      console.log(`  ${c.fail}✗ [${i}] ${entryId} (${eventType}) — entryHash mismatch`);
      console.log(`        expected: ${stored}`);
      console.log(`        got:      ${recomputed}`);
      ok = false;
      continue;
    }

    // 3. Check signature
    // Per spec §10.1: signature is over the canonical JSON of the
    // entry body without the signature and entryHash fields.
    const { signature: _s, entryHash: _h, ...bodyForSig } = e;
    const message = canonicalize(bodyForSig);
    let sigValid = false;
    try {
      sigValid = edVerify(null, Buffer.from(message), pubKeyObj, Buffer.from(signature, 'base64url'));
    } catch (err) {
      sigValid = false;
    }
    if (!sigValid) {
      console.log(`  ${c.fail}✗ [${i}] ${entryId} (${eventType}) — signature invalid`);
      ok = false;
      continue;
    }

    // 4. Check actor
    if (actorAgentType !== 'aip') {
      console.log(`  ${c.warn}⚠ [${i}] ${entryId} — actorAgentType=${actorAgentType} (expected 'aip')${c.reset}`);
    }

    console.log(`  ${c.pass}✓ [${i}] ${entryId} ${c.dim}(${eventType})${c.reset}`);
    prevHash = stored;
  }

  if (ok) {
    console.log(`${c.pass}[${logName}] ✓ Chain verified: ${entries.length} entries, all signatures valid, all hash links intact.${c.reset}`);
  } else {
    console.log(`${c.fail}[${logName}] ✗ Chain verification FAILED. Do not trust these entries.${c.reset}`);
  }
  return { ok, entries: entries.length };
}

function main() {
  const target = (process.argv[2] || 'both').toLowerCase();
  if (!['public', 'private', 'both'].includes(target)) {
    console.error(`[verify] Unknown target: ${target} (expected 'public', 'private', or 'both')`);
    process.exit(1);
  }
  if (!existsSync(PUBLIC_PATH)) {
    console.error(`[verify] Missing public DID at ${PUBLIC_PATH}. Run init-keys.mjs first.`);
    process.exit(1);
  }
  const publicDid = JSON.parse(readFileSync(PUBLIC_PATH, 'utf8'));

  const targets = target === 'both' ? ['public', 'private'] : [target];
  const results = targets.map((t) => verifyLog(t, publicDid));
  const allOk = results.every((r) => r.ok);
  if (!allOk) {
    process.exit(1);
  }
}

main();
