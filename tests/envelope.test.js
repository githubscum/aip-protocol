// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file envelope.test.js
 * @description AIP v1.1.0 §4 MessageEnvelope — wire-format conformance
 * tests for the v1.1.0 changes from v1.0.1:
 *   - envelopeId (was messageId)
 *   - from / to (was sender.did / recipient.did)
 *   - issuedAt (was timestamp)
 *   - expiresAt (new)
 *   - previousHash (new)
 *   - DUPLICATE envelopeId rejection (AIP_ERR_012)
 *   - previousHash chain break rejection (AIP_ERR_009)
 *   - expired envelope rejection (AIP_ERR_001)
 *
 * Run:   npm test
 *
 * @module aip/envelope.test
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { test, before } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  createMessageEnvelope,
  verifyMessageEnvelope,
  clearMessageIdCache,
} from '../src/messageEnvelope.js';
import { AIP_VERSION, MESSAGE_TYPES } from '../src/constants.js';
import {
  getOrCreateAgentDID,
  sign as aipSign,
  verify as aipVerify,
} from '../src/agentDid.js';
import { setDIDProvider } from '../src/didProvider.js';

// ──────────────────────────────────────────────────────────────────────────
// Setup — register a brand-neutral DIDProvider.
// ──────────────────────────────────────────────────────────────────────────

before(() => {
  setDIDProvider({
    getDID: (agentType) => getOrCreateAgentDID(agentType),
    sign:   (agentType, bytes) => aipSign(agentType, bytes),
    verify: (agentType, sig, bytes) => aipVerify(agentType, sig, bytes),
  });
  // Pre-create the agent types this test exercises.
  getOrCreateAgentDID('BUILDER');
  getOrCreateAgentDID('REVIEWER');
});

// ──────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────

function builderEnvelope(overrides = {}) {
  return createMessageEnvelope({
    fromAgentType: 'BUILDER',
    toDid:         'did:aip:REVIEWER:placeholder',
    messageType:   MESSAGE_TYPES.TASK,
    sessionId:     'envelope-test-1',
    body:          { hello: 'world' },
    ...overrides,
  });
}

// ──────────────────────────────────────────────────────────────────────────
// Case 1: v1.1.0 wire shape — envelopeId, from, to, issuedAt, expiresAt,
//          previousHash all present and well-formed.
// ──────────────────────────────────────────────────────────────────────────

test('case 1: v1.1.0 wire shape — all v1.1.0 fields present', () => {
  const env = builderEnvelope();
  assert.ok(env.envelopeId,  'envelopeId must be present (was messageId in v1.0.1)');
  assert.equal(env.aipVersion, AIP_VERSION, 'aipVersion must be the current version');
  assert.equal(env.messageType, MESSAGE_TYPES.TASK);
  assert.equal(typeof env.from, 'string', 'from must be a string AgentDID');
  assert.equal(env.to, 'did:aip:REVIEWER:placeholder');
  assert.ok(env.issuedAt,  'issuedAt must be present (was timestamp in v1.0.1)');
  assert.ok(env.expiresAt, 'expiresAt must be present (new in v1.1.0)');
  assert.ok(env.signature, 'signature must be present');
  // previousHash is null on the first envelope in a session
  assert.equal(env.previousHash, null,
    'previousHash must be null on the first envelope in a session');
  // v1.0.1 fields must NOT be present
  assert.equal(env.messageId, undefined,
    'v1.0.1 messageId must NOT be present');
  assert.equal(env.sender, undefined, 'v1.0.1 sender must NOT be present');
  assert.equal(env.recipient, undefined, 'v1.0.1 recipient must NOT be present');
  assert.equal(env.timestamp, undefined, 'v1.0.1 timestamp must NOT be present');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 2: verify accepts a freshly-constructed envelope.
// ──────────────────────────────────────────────────────────────────────────

test('case 2: verify accepts a freshly-constructed envelope', () => {
  const env = builderEnvelope({ sessionId: 'envelope-test-2' });
  const result = verifyMessageEnvelope(env, 'BUILDER');
  assert.equal(result.valid, true, `expected valid, got ${result.reason}`);
  // Suppress unused
  void result;
});

// ──────────────────────────────────────────────────────────────────────────
// Case 3: duplicate envelopeId in the same session is rejected.
// ──────────────────────────────────────────────────────────────────────────

test('case 3: duplicate envelopeId → AIP_ERR_012', () => {
  const sessionId = 'envelope-test-3';
  clearMessageIdCache(sessionId);
  const env = builderEnvelope({ sessionId });
  // First verify — accepts and records the envelopeId
  const first = verifyMessageEnvelope(env, 'BUILDER');
  assert.equal(first.valid, true, 'first verify should accept');
  // Second verify with the same envelopeId — should reject as duplicate
  const second = verifyMessageEnvelope(env, 'BUILDER');
  assert.equal(second.valid, false, 'duplicate envelopeId must be rejected');
  assert.equal(second.errorCode, 'AIP_ERR_012', `expected AIP_ERR_012, got ${second.errorCode}`);
  assert.match(second.reason, /Duplicate/i, 'reason should mention Duplicate');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 4: previousHash chain break — second envelope must reference the
//          first envelope's hash. If it claims a different hash, reject.
// ──────────────────────────────────────────────────────────────────────────

test('case 4: previousHash chain break → AIP_ERR_009', () => {
  const sessionId = 'envelope-test-4';
  clearMessageIdCache(sessionId);
  // First envelope — accepted
  const env1 = builderEnvelope({ sessionId });
  const first = verifyMessageEnvelope(env1, 'BUILDER');
  assert.equal(first.valid, true);
  // Second envelope in the same session — the creator-side anchor
  // automatically chains it. Now if we forge an envelope with a wrong
  // previousHash, verify should reject.
  const env2 = createMessageEnvelope({
    fromAgentType: 'BUILDER',
    toDid:         'did:aip:REVIEWER:placeholder',
    messageType:   MESSAGE_TYPES.RESULT,
    sessionId,
    body:          { ok: true },
    previousHash:  'a'.repeat(64),  // forged chain link
  });
  const result = verifyMessageEnvelope(env2, 'BUILDER');
  assert.equal(result.valid, false, 'forged previousHash must be rejected');
  assert.equal(result.errorCode, 'AIP_ERR_009', `expected AIP_ERR_009, got ${result.errorCode}`);
  assert.match(result.reason, /previousHash/i, 'reason should mention previousHash');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 5: expired envelope (expiresAt in the past) → AIP_ERR_001.
// ──────────────────────────────────────────────────────────────────────────

test('case 5: expired envelope (expiresAt < now) → AIP_ERR_001', () => {
  const sessionId = 'envelope-test-5';
  clearMessageIdCache(sessionId);
  // Build an envelope whose expiresAt is in the past
  const past = new Date(Date.now() - 60_000).toISOString();
  const env = createMessageEnvelope({
    fromAgentType: 'BUILDER',
    toDid:         'did:aip:REVIEWER:placeholder',
    messageType:   MESSAGE_TYPES.TASK,
    sessionId,
    body:          { hello: 'world' },
    issuedAt:      past,
    expiresAt:     past,
  });
  const result = verifyMessageEnvelope(env, 'BUILDER');
  assert.equal(result.valid, false, 'expired envelope must be rejected');
  assert.equal(result.errorCode, 'AIP_ERR_001', `expected AIP_ERR_001, got ${result.errorCode}`);
  assert.match(result.reason, /expired/i, 'reason should mention expired');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 6: future-dated issuedAt is rejected (clock skew protection).
//          v1.1.0: now uses AIP_ERR_052 (ENVELOPE_FRESHNESS_VIOLATION).
//          Previously reused AIP_ERR_013 (TASK_PAYLOAD_TOO_LARGE) which
//          was semantically wrong; see CHANGELOG.md "v1.1.0 — Day-0
//          cleanup" for the migration note.
// ──────────────────────────────────────────────────────────────────────────

test('case 6: issuedAt in the future → AIP_ERR_052', () => {
  const sessionId = 'envelope-test-6';
  clearMessageIdCache(sessionId);
  const future = new Date(Date.now() + 5 * 60_000).toISOString();  // 5 min ahead
  const env = createMessageEnvelope({
    fromAgentType: 'BUILDER',
    toDid:         'did:aip:REVIEWER:placeholder',
    messageType:   MESSAGE_TYPES.TASK,
    sessionId,
    body:          { hello: 'world' },
    issuedAt:      future,
    expiresAt:     new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  const result = verifyMessageEnvelope(env, 'BUILDER');
  assert.equal(result.valid, false, 'future-dated envelope must be rejected');
  assert.equal(result.errorCode, 'AIP_ERR_052', `expected AIP_ERR_052, got ${result.errorCode}`);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 7: signature tampered → AIP_ERR_008.
// ──────────────────────────────────────────────────────────────────────────

test('case 7: tampered body invalidates signature → AIP_ERR_008', () => {
  const sessionId = 'envelope-test-7';
  clearMessageIdCache(sessionId);
  const env = builderEnvelope({ sessionId });
  // Tamper with the body — the signature no longer matches the canonical body
  const tampered = { ...env, body: { hello: 'TAMPERED' } };
  const result = verifyMessageEnvelope(tampered, 'BUILDER');
  assert.equal(result.valid, false, 'tampered envelope must be rejected');
  assert.equal(result.errorCode, 'AIP_ERR_008', `expected AIP_ERR_008, got ${result.errorCode}`);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 8: aipVersion mismatch → AIP_ERR_051
//          (ENVELOPE_VERSION_NOT_SUPPORTED, allocated in v1.1.0 to
//          replace the previous reuse of AIP_ERR_020
//          CAPABILITY_EXPIRED. See CHANGELOG.md "v1.1.0 — Day-0
//          cleanup" for the migration note.)
// ──────────────────────────────────────────────────────────────────────────

test('case 8: aipVersion mismatch → AIP_ERR_051', () => {
  const sessionId = 'envelope-test-8';
  clearMessageIdCache(sessionId);
  const env = builderEnvelope({ sessionId });
  const wrongVersion = { ...env, aipVersion: '0.0.0' };
  const result = verifyMessageEnvelope(wrongVersion, 'BUILDER');
  assert.equal(result.valid, false, 'version-mismatch envelope must be rejected');
  assert.equal(result.errorCode, 'AIP_ERR_051', `expected AIP_ERR_051, got ${result.errorCode}`);
});

// Case 9: past-dated issuedAt is rejected (clock skew protection).
//          v1.1.0: now uses AIP_ERR_052 (ENVELOPE_FRESHNESS_VIOLATION).
//          The past-direction path was previously untested; case 6 only
//          covered the future-direction path. Both directions now share
//          the same dedicated code per §16.10.

test('case 9: issuedAt in the past → AIP_ERR_052', () => {
  const sessionId = 'envelope-test-9';
  clearMessageIdCache(sessionId);
  // 10 minutes in the past — past the REJECT_PAST_MS (5 min) window
  const past = new Date(Date.now() - 10 * 60_000).toISOString();
  const env = createMessageEnvelope({
    fromAgentType: 'BUILDER',
    toDid:         'did:aip:REVIEWER:placeholder',
    messageType:   MESSAGE_TYPES.TASK,
    sessionId,
    body:          { hello: 'world' },
    issuedAt:      past,
    // expiresAt must also be in the past, otherwise the envelope is
    // rejected for expiry (AIP_ERR_001) before freshness is checked.
    expiresAt:     past,
  });
  const result = verifyMessageEnvelope(env, 'BUILDER');
  assert.equal(result.valid, false, 'past-dated envelope must be rejected');
  assert.equal(result.errorCode, 'AIP_ERR_052', `expected AIP_ERR_052, got ${result.errorCode}`);
});
