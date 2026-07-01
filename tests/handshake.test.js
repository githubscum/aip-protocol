// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file handshake.test.js
 * @description Smoke test for AIP v1.0.1 §6 handshake. Specifically verifies
 * the "capability intersection" gate: when the builder requests a
 * capability the reviewer does not support, the HANDSHAKE_REPLY must
 * carry `decision: "reject"` (not silently include the unsupported cap
 * in a `matchedCapabilities` array).
 *
 * Per spec §6.2–§6.3, the handshake uses two envelope types:
 *   - HANDSHAKE_OFFER   (initiator → peer)
 *   - HANDSHAKE_REPLY   (peer → initiator, body has decision: "accept"|"reject")
 *
 * Run:   npm test
 * (or:  node --test tests/handshake.test.js)
 *
 * @module aip/handshake.test
 * @author AIP Protocol contributors
 * @version 1.0.1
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
// Case 1 — Happy path. All requested caps are supported → HANDSHAKE_REPLY
//          with decision: "accept".
// ──────────────────────────────────────────────────────────────────────────

test('case 1: happy path — HANDSHAKE_REPLY with decision: "accept"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const m = hs(BUILDER, reviewerDid, REVIEWER_SUPPORTED.slice(0, 2));
  await m.sendOffer();

  // Sanity: OFFER envelope is the right type
  assert.equal(
    m.offerEnvelope.messageType, MESSAGE_TYPES.HANDSHAKE_OFFER,
    'case1: OFFER envelope must be HANDSHAKE_OFFER'
  );

  const reply = m.sendReply(REVIEWER);

  // The reply must be HANDSHAKE_REPLY with decision: "accept"
  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case1: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'accept', 'case1: decision must be "accept"');
  assert.equal(m.state, 'ESTABLISHED', 'case1: state should be ESTABLISHED');

  // matched caps = the requested caps (full intersection)
  assert.deepEqual(
    reply.body.matchedCapabilities,
    REVIEWER_SUPPORTED.slice(0, 2),
    'case1: matchedCapabilities must equal what was requested (full intersection)'
  );
  // No unsupported caps in the offer
  assert.equal(
    reply.body.unsupportedCapabilities.length, 0,
    'case1: no unsupported capabilities on a happy path'
  );
});

// ──────────────────────────────────────────────────────────────────────────
// Case 2 — Partial mismatch. 2 of 4 requested are unsupported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 2: partial mismatch → HANDSHAKE_REPLY with decision: "reject"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = [
    'analyze.code',          // supported
    'analyze.security',      // supported
    'review.critique',       // NOT in REVIEWER's vector
    'review.audit',          // NOT in REVIEWER's vector
  ];
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendOffer();
  const reply = m.sendReply(REVIEWER);

  // The reply must be HANDSHAKE_REPLY with decision: "reject"
  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case2: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'reject', 'case2: decision must be "reject"');
  assert.equal(m.state, 'REJECTED', 'case2: state should be REJECTED');

  // reason must be CAPABILITY_NOT_MET and missing caps must be enumerated
  assert.equal(
    reply.body.rejectionReason, 'CAPABILITY_NOT_MET',
    'case2: rejectionReason must be CAPABILITY_NOT_MET'
  );
  assert.deepEqual(
    [...reply.body.missingCapabilities].sort(),
    ['review.audit', 'review.critique'],
    'case2: REJECT body must enumerate the missing caps'
  );
});

// ──────────────────────────────────────────────────────────────────────────
// Case 3 — Disjoint. No requested cap is supported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 3: disjoint sets → HANDSHAKE_REPLY with decision: "reject"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = ['delegate.activate', 'sign.aac'];   // these are DEPLOYER's
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendOffer();
  const reply = m.sendReply(REVIEWER);

  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case3: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'reject', 'case3: decision must be "reject"');
  assert.equal(m.state, 'REJECTED', 'case3: state should be REJECTED');
  assert.equal(reply.body.rejectionReason, 'CAPABILITY_NOT_MET', 'case3: rejectionReason');
  assert.equal(reply.body.missingCapabilities.length, 2, 'case3: must list both missing caps');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 4 — The exact critique scenario. 6 requested, 3 supported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 4: critique scenario — 3 unsupported caps in REJECT body, decision: "reject"', async () => {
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
  await m.sendOffer();
  const reply = m.sendReply(REVIEWER);

  // Must be HANDSHAKE_REPLY with decision: "reject"
  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case4: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'reject',
    'case4: decision must be "reject" — the protocol correctly rejects');
  assert.equal(m.state, 'REJECTED',
    'case4: state must be REJECTED — the protocol correctly rejects');

  assert.deepEqual(
    [...reply.body.missingCapabilities].sort(),
    ['review.audit', 'review.critique', 'review.spec_match'],
    'case4: the 3 "unsupported" caps go in the REJECT body, never in matchedCapabilities'
  );
});
