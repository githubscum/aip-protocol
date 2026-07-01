// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file handshake.test.js
 * @description Smoke test for AIP v1.0 §8 handshake. Specifically verifies
 * the "capability intersection" gate: when the builder requests a
 * capability the reviewer does not support, the handshake must REJECT
 * (not silently include the unsupported cap in the ACCEPT frame).
 *
 * Run:   npm test
 * (or:  node --test tests/handshake.test.js)
 *
 * @module aip/handshake.test
 * @author AIP Protocol contributors
 * @version 0.1.0
 */

import { test, before } from 'node:test';
import { strict as assert } from 'node:assert';
import { HandshakeStateMachine } from '../src/handshake.js';
import { MESSAGE_TYPES } from '../src/constants.js';
import {
  getOrCreateAgentDID,
  sign as aipSign,
  verify as aipVerify,
} from '../src/agentDid.js';
import { setDIDProvider } from '../src/didProvider.js';

// ──────────────────────────────────────────────────────────────────────────
// Test identity. Brand-neutral — the AIP module is product-neutral; this
// test supplies generic identity options via the DIDProvider seam.
// ──────────────────────────────────────────────────────────────────────────

const TEST_IDENTITY = {
  controller: 'did:aip:test:handshake-smoke-root',
  owner: {
    name: 'handshake-smoke',
    org:  'AIP Test Harness',
    contactProof: 'smoke-commitment-do-not-use-in-prod',
  },
  auditEndpoint: 'http://localhost:0/audit',  // never actually hit
};

const BUILDER = 'BUILDER';
const REVIEWER = 'REVIEWER';

// REVIEWER's capability vector is the canonical one from constants.js
const REVIEWER_SUPPORTED = ['analyze.code', 'analyze.security', 'certify.artifact'];

// ──────────────────────────────────────────────────────────────────────────
// Setup — register a brand-neutral DIDProvider once.
// ──────────────────────────────────────────────────────────────────────────

before(() => {
  setDIDProvider({
    getDID:    (agentType) => getOrCreateAgentDID(agentType, TEST_IDENTITY),
    sign:      (agentType, bytes) => aipSign(agentType, bytes),
    verify:    (agentType, sig, bytes) => aipVerify(agentType, sig, bytes),
    getPrincipal: () => ({
      id: TEST_IDENTITY.owner.name,
      commitment: TEST_IDENTITY.owner.contactProof,
    }),
  });
  // Pre-create DIDs so resolve() finds them.
  getOrCreateAgentDID(BUILDER, TEST_IDENTITY);
  getOrCreateAgentDID(REVIEWER, TEST_IDENTITY);
});

// Convenience constructor
function hs(initiatorAgentType, responderDid, requestedCapabilities) {
  return new HandshakeStateMachine({
    initiatorAgentType,
    responderDid,
    requestedCapabilities,
    sessionPurpose: 'handshake.test.js',
  });
}

// Resolve the responder DID from the registry
function didFor(agentType) {
  return getOrCreateAgentDID(agentType, TEST_IDENTITY).did;
}

// ──────────────────────────────────────────────────────────────────────────
// Case 1 — Happy path. All requested caps are supported.
// ──────────────────────────────────────────────────────────────────────────

test('case 1: happy path accepts when all requested caps are supported', async () => {
  const reviewerDid = didFor(REVIEWER);

  const m = hs(BUILDER, reviewerDid, REVIEWER_SUPPORTED.slice(0, 2));
  await m.sendHello();
  m.sendCapability(REVIEWER);

  // Sanity: the capability envelope reports nothing unsupported
  assert.equal(
    m.capabilityEnvelope.body.unsupportedCapabilities.length, 0,
    'case1: capability envelope must report zero unsupported caps'
  );

  const accept = m.accept();
  assert.equal(m.state, 'ACCEPTED', 'case1: state should be ACCEPTED');
  assert.equal(accept.messageType, MESSAGE_TYPES.ACCEPT, 'case1: envelope type');
  assert.deepEqual(
    accept.body.acceptedCapabilities,
    REVIEWER_SUPPORTED.slice(0, 2),
    'case1: accepted caps must equal what was requested (full intersection)'
  );
});

// ──────────────────────────────────────────────────────────────────────────
// Case 2 — Partial mismatch. 2 of 4 requested are unsupported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 2: partial mismatch → REJECT, no ACCEPT frame exists', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = [
    'analyze.code',          // supported
    'analyze.security',      // supported
    'review.critique',       // NOT in REVIEWER's vector
    'review.audit',          // NOT in REVIEWER's vector
  ];
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendHello();
  m.sendCapability(REVIEWER);

  // The capability envelope should list the 2 unsupported.
  assert.deepEqual(
    [...m.capabilityEnvelope.body.unsupportedCapabilities].sort(),
    ['review.audit', 'review.critique'],
    'case2: capability envelope must list the unsupported caps'
  );

  // accept() must NOT return an ACCEPT — it must return a REJECT
  const result = m.accept();
  assert.equal(m.state, 'REJECTED', 'case2: state should be REJECTED');
  assert.equal(
    result.messageType, MESSAGE_TYPES.REJECT,
    'case2: returned envelope must be REJECT, not ACCEPT'
  );
  assert.equal(
    result.body.reason, 'CAPABILITY_NOT_MET',
    'case2: reason must be CAPABILITY_NOT_MET'
  );
  assert.deepEqual(
    [...result.body.missingCapabilities].sort(),
    ['review.audit', 'review.critique'],
    'case2: REJECT body must enumerate the missing caps'
  );
  // And critically: there must be NO accept envelope at all
  assert.equal(m.acceptEnvelope, null, 'case2: acceptEnvelope must remain null on reject');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 3 — Disjoint. No requested cap is supported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 3: disjoint sets → REJECT', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = ['delegate.activate', 'sign.aac'];   // these are DEPLOYER's
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendHello();
  m.sendCapability(REVIEWER);

  assert.equal(
    m.capabilityEnvelope.body.unsupportedCapabilities.length, 2,
    'case3: capability envelope must list both as unsupported'
  );

  const result = m.accept();
  assert.equal(m.state, 'REJECTED', 'case3: state should be REJECTED');
  assert.equal(result.messageType, MESSAGE_TYPES.REJECT, 'case3: must be REJECT');
  assert.equal(result.body.reason, 'CAPABILITY_NOT_MET', 'case3: reason');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 4 — The exact critique scenario. 6 requested, 3 supported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 4: critique scenario — 3 unsupported caps land in REJECT, no ACCEPT exists', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = [
    'analyze.code',          // supported
    'analyze.security',      // supported
    'certify.artifact',      // supported
    'review.critique',       // unsupported
    'review.audit',          // unsupported
    'review.spec_match',     // unsupported
  ];
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendHello();
  m.sendCapability(REVIEWER);

  // Capability envelope reports 3 unsupported
  assert.equal(
    m.capabilityEnvelope.body.unsupportedCapabilities.length, 3,
    'case4: capability envelope must report 3 unsupported'
  );

  // accept() must turn into a REJECT — NOT an ACCEPT with all 6 caps
  const result = m.accept();
  assert.equal(m.state, 'REJECTED',
    'case4: state must be REJECTED — the protocol correctly rejects');
  assert.equal(result.messageType, MESSAGE_TYPES.REJECT,
    'case4: returned envelope is REJECT, not ACCEPT');
  assert.deepEqual(
    [...result.body.missingCapabilities].sort(),
    ['review.audit', 'review.critique', 'review.spec_match'],
    'case4: the 3 "unsupported" caps go in the REJECT, never in an ACCEPT'
  );
  assert.equal(m.acceptEnvelope, null,
    'case4: there is NO accept envelope');
});
