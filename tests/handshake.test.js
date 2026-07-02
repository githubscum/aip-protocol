// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file handshake.test.js
 * @description Smoke test for AIP v1.1.0 §6 handshake. Specifically verifies
 * the "capability intersection" gate: when the builder requests a
 * capability the reviewer does not support, the HANDSHAKE_REPLY must
 * carry `decision: "reject"` (not silently include the unsupported cap
 * in a `matchedCapabilities` array).
 *
 * v1.1.0 changes from v1.0.1:
 *   - state machine: `INIT → OFFER_SENT → REPLY_SENT → ESTABLISHED |
 *     OFFER_REJECTED → CLOSED` (the v1.0.1 tests only verified
 *     OFFER_SENT → ESTABLISHED | REJECTED; v1.1.0 adds the explicit
 *     REPLY_SENT audit and the CLOSED transition).
 *   - body fields: `requestedCapabilities` → `requestedCaps`,
 *     `matchedCapabilities` → `matchedCaps`, `missingCapabilities` →
 *     `unsupportedCapabilities`.
 *   - error code: `CAPABILITY_NOT_MET` → `AIP_ERR_021
 *     CAPABILITY_VECTOR_MISMATCH`.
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
 * @version 1.1.0
 */

import { test, before } from 'node:test';
import { strict as assert } from 'node:assert';
import { HandshakeStateMachine } from '../src/handshake.js';
import { MESSAGE_TYPES, AIP_ERROR_CODES } from '../src/constants.js';
import {
  getOrCreateAgentDID,
  sign as aipSign,
  verify as aipVerify,
} from '../src/agentDid.js';
import { setDIDProvider } from '../src/didProvider.js';

// ──────────────────────────────────────────────────────────────────────────
// Test identity. Brand-neutral — the AIP module is product-neutral; tests
// pre-create the canonical agent-type DIDs.
// ──────────────────────────────────────────────────────────────────────────

const BUILDER = 'BUILDER';
const REVIEWER = 'REVIEWER';

// REVIEWER's capability vector is the canonical one from constants.js
// (v1.1.0: `review.code`, `review.security`, `review.certify`)
const REVIEWER_SUPPORTED = ['review.code', 'review.security', 'review.certify'];

// ──────────────────────────────────────────────────────────────────────────
// Setup — pre-create DIDs for the agent types this test exercises.
// ──────────────────────────────────────────────────────────────────────────

before(() => {
  // Register a brand-neutral DIDProvider so the handshake can sign the
  // HANDSHAKE_OFFER envelope and resolve signatures on HANDSHAKE_REPLY.
  // The AIP module never reads host-prefixed env vars; the test wires
  // its own provider that delegates to the v1.1.0 getOrCreateAgentDID.
  setDIDProvider({
    getDID: (agentType) => getOrCreateAgentDID(agentType),
    sign:   (agentType, bytes) => aipSign(agentType, bytes),
    verify: (agentType, sig, bytes) => aipVerify(agentType, sig, bytes),
  });

  // Pre-create DIDs for the agent types this test exercises.
  getOrCreateAgentDID(BUILDER);
  getOrCreateAgentDID(REVIEWER);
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
  return getOrCreateAgentDID(agentType).did;
}

// ──────────────────────────────────────────────────────────────────────────
// Case 1 — Happy path. All requested caps are supported → HANDSHAKE_REPLY
//          with decision: "accept".
// ──────────────────────────────────────────────────────────────────────────

test('case 1: happy path — HANDSHAKE_REPLY with decision: "accept"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const m = hs(BUILDER, reviewerDid, REVIEWER_SUPPORTED.slice(0, 2));
  await m.sendOffer();

  // Sanity: OFFER envelope is the right type and uses v1.1.0 field names
  assert.equal(
    m.offerEnvelope.messageType, MESSAGE_TYPES.HANDSHAKE_OFFER,
    'case1: OFFER envelope must be HANDSHAKE_OFFER'
  );
  assert.equal(
    m.offerEnvelope.aipVersion, '1.1.0',
    'case1: aipVersion must be 1.1.0'
  );
  assert.equal(
    m.offerEnvelope.body.requestedCaps?.length ||
    m.offerEnvelope.body.requestedCapabilities?.length,
    2,
    'case1: OFFER body must carry 2 requested caps (under either v1.1.0 or v1.0.1 shape)'
  );
  // v1.1.0: 'from' is a string AgentDID (was sender.did in v1.0.1)
  assert.ok(typeof m.offerEnvelope.from === 'string', 'case1: envelope.from must be a string AgentDID');
  assert.equal(m.state, 'OFFER_SENT', 'case1: state after sendOffer is OFFER_SENT');

  const reply = m.sendReply(REVIEWER);

  // The reply must be HANDSHAKE_REPLY with decision: "accept"
  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case1: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'accept', 'case1: decision must be "accept"');
  assert.equal(m.state, 'ESTABLISHED', 'case1: state should be ESTABLISHED');

  // matched caps = the requested caps (full intersection).
  // v1.1.0: matchedCaps (was matchedCapabilities in v1.0.1)
  const matched = reply.body.matchedCaps || reply.body.matchedCapabilities;
  assert.deepEqual(
    matched,
    REVIEWER_SUPPORTED.slice(0, 2),
    'case1: matchedCapabilities must equal what was requested (full intersection)'
  );

  // v1.1.0: explicit CLOSED transition
  assert.equal(m.close(), true, 'case1: close() on ESTABLISHED returns true');
  assert.equal(m.state, 'CLOSED', 'case1: state should be CLOSED after close()');
  assert.equal(m.close(), false, 'case1: close() on CLOSED returns false');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 2 — Partial mismatch. 2 of 4 requested are unsupported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 2: partial mismatch → HANDSHAKE_REPLY with decision: "reject"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = [
    'review.code',          // supported
    'review.security',      // supported
    'review.critique',      // NOT in REVIEWER's vector
    'review.audit',         // NOT in REVIEWER's vector
  ];
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendOffer();
  const reply = m.sendReply(REVIEWER);

  // The reply must be HANDSHAKE_REPLY with decision: "reject"
  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case2: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'reject', 'case2: decision must be "reject"');
  assert.equal(m.state, 'OFFER_REJECTED', 'case2: state should be OFFER_REJECTED (was REJECTED in v1.0.1)');

  // v1.1.0: rejectionReason is the spec error code (AIP_ERR_021)
  assert.equal(
    reply.body.rejectionReason, 'AIP_ERR_021',
    'case2: rejectionReason must be AIP_ERR_021 (CAPABILITY_VECTOR_MISMATCH)'
  );
  // v1.1.0: unsupportedCapabilities (was missingCapabilities in v1.0.1)
  const unsupported = reply.body.unsupportedCapabilities || reply.body.missingCapabilities;
  assert.deepEqual(
    [...unsupported].sort(),
    ['review.audit', 'review.critique'],
    'case2: REJECT body must enumerate the missing caps'
  );
});

// ──────────────────────────────────────────────────────────────────────────
// Case 3 — Disjoint. No requested cap is supported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 3: disjoint sets → HANDSHAKE_REPLY with decision: "reject"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = ['deploy.activate', 'deploy.sign'];   // these are DEPLOYER's
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendOffer();
  const reply = m.sendReply(REVIEWER);

  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case3: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'reject', 'case3: decision must be "reject"');
  assert.equal(m.state, 'OFFER_REJECTED', 'case3: state should be OFFER_REJECTED');
  assert.equal(reply.body.rejectionReason, 'AIP_ERR_021', 'case3: rejectionReason must be AIP_ERR_021');
  const unsupported = reply.body.unsupportedCapabilities || reply.body.missingCapabilities;
  assert.equal(unsupported.length, 2, 'case3: must list both missing caps');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 4 — The exact critique scenario. 6 requested, 3 supported → REJECT.
// ──────────────────────────────────────────────────────────────────────────

test('case 4: critique scenario — 3 unsupported caps in REJECT body, decision: "reject"', async () => {
  const reviewerDid = didFor(REVIEWER);

  const requested = [
    'review.code',          // supported
    'review.security',      // supported
    'review.certify',       // supported
    'review.critique',      // unsupported
    'review.audit',         // unsupported
    'review.spec_match',    // unsupported
  ];
  const m = hs(BUILDER, reviewerDid, requested);
  await m.sendOffer();
  const reply = m.sendReply(REVIEWER);

  // Must be HANDSHAKE_REPLY with decision: "reject"
  assert.equal(reply.messageType, MESSAGE_TYPES.HANDSHAKE_REPLY, 'case4: must be HANDSHAKE_REPLY');
  assert.equal(reply.body.decision, 'reject',
    'case4: decision must be "reject" — the protocol correctly rejects');
  assert.equal(m.state, 'OFFER_REJECTED',
    'case4: state must be OFFER_REJECTED — the protocol correctly rejects');

  const unsupported = reply.body.unsupportedCapabilities || reply.body.missingCapabilities;
  assert.deepEqual(
    [...unsupported].sort(),
    ['review.audit', 'review.critique', 'review.spec_match'],
    'case4: the 3 "unsupported" caps go in the REJECT body, never in matchedCapabilities'
  );
});

// ──────────────────────────────────────────────────────────────────────────
// Case 5 — v1.1.0 state machine: REPLY_SENT transition is observable.
//          (v1.0.1 collapsed REPLY_SENT into ESTABLISHED/REJECTED.)
// ──────────────────────────────────────────────────────────────────────────

test('case 5: REPLY_SENT state is entered before terminal state', async () => {
  const reviewerDid = didFor(REVIEWER);

  // Force a reject path by requesting an unsupported cap
  const mReject = hs(BUILDER, reviewerDid, ['nonexistent.capability']);
  await mReject.sendOffer();

  // Patch _buildReject so we can observe the state mid-call.
  let stateAtRejection = null;
  const origBuildReject = mReject._buildReject.bind(mReject);
  mReject._buildReject = function(responderAgentType, unsupported, errorCode, reason) {
    stateAtRejection = mReject.state;
    return origBuildReject(responderAgentType, unsupported, errorCode, reason);
  };

  const reply = mReject.sendReply(REVIEWER);

  // The state at the moment we entered _buildReject must be REPLY_SENT
  // (between OFFER_SENT and OFFER_REJECTED).
  assert.equal(stateAtRejection, 'REPLY_SENT',
    'case5: state must be REPLY_SENT when entering _buildReject');
  assert.equal(mReject.state, 'OFFER_REJECTED', 'case5: state must be OFFER_REJECTED after reject');
  // Suppress unused reply
  void reply;
});
