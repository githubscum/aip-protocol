// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file attestation.test.js
 * @description Smoke test for AIP §5.3 attestation module. Six cases:
 *   1. Happy path — attest + verify, expect valid:true
 *   2. Nullifier reuse — verify same attestation twice, expect AIP_ERR_030
 *   3. Tampered proof — flip a byte in the proof, expect AIP_ERR_029
 *   4. Wrong ceremony — substitute an unregistered ceremonyId, expect AIP_ERR_032
 *   5. Expired epoch — submit epoch from >REJECT_PAST_MS ago, expect AIP_ERR_031
 *   6. Forged commitmentRoot (in-circuit reject) — expect AIP_ERR_029
 *
 * v1.1.0 changes from v1.0.1:
 *   - test identity is now a real AgentDID created via
 *     getOrCreateAgentDID() with a registered agent-type code
 *     (v1.0.1 passed a synthetic `did:aip:test:...` literal — no
 *     longer valid; the new DID method requires did:aip:<AGENT_TYPE>:
 *     <base32>).
 *   - getOrCreateAgentDID no longer accepts a TEST_IDENTITY options
 *     arg (controller/owner/auditEndpoint were dropped in v1.1.0).
 *   - The audit log records `actorAgentType` (was `actorDID`); the
 *     test actor must be a registered agent-type code so the DIDProvider
 *     can resolve a key.
 *
 * Run:   npm test
 * (or:  node --test tests/attestation.test.js)
 *
 * @module aip/attestation.test
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { test, before } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  attest,
  verify_principal_attestation,
  CEREMONY_ID as AIP_CEREMONY_ID,
  PROVING_SYSTEM_ID as AIP_PROVING_SYSTEM_ID,
} from '../src/attestation.js';
import { reset as resetNullifiers } from '../src/nullifierStore.js';
import { isCeremonyRegistered } from '../src/ceremonyRegistry.js';
import { REJECT_PAST_MS } from '../src/constants.js';
import {
  getOrCreateAgentDID,
  sign as aipSign,
  verify as aipVerify,
} from '../src/agentDid.js';
import { setDIDProvider } from '../src/didProvider.js';

// ──────────────────────────────────────────────────────────────────────────
// Test identity (v1.1.0).
//
// Brand-neutral — the AIP module is product-neutral. We use the
// canonical AGENT_TYPE_REGISTRY codes; the issuer is treated as a
// generic RESEARCHER (the producer of attestations), and the test
// verifier runs as a BUILDER (a generic consumer). No host-prefixed
// env vars, no AIP_NAMESPACE, no controller/owner/auditEndpoint.
// ──────────────────────────────────────────────────────────────────────────

const ISSUER_AGENT_TYPE  = 'RESEARCHER';
const VERIFIER_AGENT_TYPE = 'BUILDER';
const ISSUER_DID = (() => {
  // Pre-create the issuer DID; the test verifies the exact DID that
  // getOrCreateAgentDID produced.
  return getOrCreateAgentDID(ISSUER_AGENT_TYPE).did;
})();
const SESSION_BASE = 'attest-test';

// ──────────────────────────────────────────────────────────────────────────
// Setup — register a brand-neutral DIDProvider once and reset nullifiers.
// ──────────────────────────────────────────────────────────────────────────

before(() => {
  setDIDProvider({
    getDID:    (agentType) => getOrCreateAgentDID(agentType),
    sign:      (agentType, bytes) => aipSign(agentType, bytes),
    verify:    (agentType, sig, bytes) => aipVerify(agentType, sig, bytes),
  });
  // Reset the nullifier store so the test is deterministic across runs.
  resetNullifiers();
});

// ──────────────────────────────────────────────────────────────────────────
// Case 1: Happy path
// ──────────────────────────────────────────────────────────────────────────

test('case 1: happy path (attest + verify)', async () => {
  const epoch = Math.floor(Date.now() / 1000);
  const attestation = await attest({
    principalId: `${SESSION_BASE}-1::happy`,
    issuerDid:    ISSUER_DID,
    epoch,
  });

  // Sanity: every required field is present and well-formed.
  assert.ok(attestation.proof,                  'proof missing');
  assert.ok(attestation.publicInputs,           'publicInputs missing');
  assert.equal(typeof attestation.nullifier,    'string');
  assert.equal(attestation.nullifier.length,    64);
  assert.equal(attestation.ceremonyId,          AIP_CEREMONY_ID);
  assert.equal(attestation.provingSystemId,     AIP_PROVING_SYSTEM_ID);
  assert.equal(attestation.epoch,               epoch);

  // Verify with the issuer/principalIdHash so the nullifier is recorded.
  const result = await verify_principal_attestation(attestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: attestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-1`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
  });
  assert.equal(result.valid, true, `expected valid, got ${JSON.stringify(result)}`);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 2: Nullifier reuse — second verify of the same attestation fails
// ──────────────────────────────────────────────────────────────────────────

test('case 2: nullifier reuse (verify same twice)', async () => {
  // Fresh attestation: the previous case already recorded its nullifier.
  const epoch = Math.floor(Date.now() / 1000) + 1;  // bump epoch to be safe
  const attestation = await attest({
    principalId: `${SESSION_BASE}-2::reuse`,
    issuerDid:    ISSUER_DID,
    epoch,
  });

  // First verify — record the nullifier.
  const first = await verify_principal_attestation(attestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: attestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-2`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
  });
  assert.equal(first.valid, true, 'first verify should pass');

  // Second verify — should be rejected for nullifier reuse.
  const second = await verify_principal_attestation(attestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: attestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-2-replay`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
  });
  assert.equal(second.valid, false, 'second verify should fail');
  assert.equal(second.errorCode, 'AIP_ERR_030', `expected AIP_ERR_030, got ${second.errorCode}`);
  assert.match(second.reason, /Nullifier/, 'reason should mention Nullifier');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 3: Tampered proof — flip a byte, expect AIP_ERR_029
// ──────────────────────────────────────────────────────────────────────────

test('case 3: tampered proof (flip byte in pi_a)', async () => {
  const epoch = Math.floor(Date.now() / 1000) + 2;
  const attestation = await attest({
    principalId: `${SESSION_BASE}-3::tamper`,
    issuerDid:    ISSUER_DID,
    epoch,
  });

  // Tamper: flip the first hex char of pi_a[0] from a digit to a different
  // digit. snarkjs proof.pi_a[0] is a decimal-string BigInt — we munge a
  // digit and convert back.
  const original = attestation.proof.pi_a[0];
  // Add 1 to the first digit, modulo 10. E.g. "8127..." -> "9127..."
  const tampered = (BigInt(original) + 1n).toString();

  const tamperedAttestation = {
    ...attestation,
    proof: { ...attestation.proof, pi_a: [tampered, ...attestation.proof.pi_a.slice(1)] },
  };

  const result = await verify_principal_attestation(tamperedAttestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: tamperedAttestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-3`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
    recordNullifier: false,  // tamper should fail before recording
  });
  assert.equal(result.valid, false, 'tampered verify should fail');
  assert.equal(result.errorCode, 'AIP_ERR_029', `expected AIP_ERR_029, got ${result.errorCode}`);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 4: Wrong ceremony — substitute a bogus ceremonyId, expect AIP_ERR_032
// ──────────────────────────────────────────────────────────────────────────

test('case 4: wrong ceremonyId (aip-pots-fake-v9999)', async () => {
  const epoch = Math.floor(Date.now() / 1000) + 3;
  const attestation = await attest({
    principalId: `${SESSION_BASE}-4::wrong-ceremony`,
    issuerDid:    ISSUER_DID,
    epoch,
  });

  const bogusId = 'aip-pots-fake-v9999';
  assert.equal(isCeremonyRegistered(bogusId), false, 'test sanity: bogus id should not be registered');

  const tamperedAttestation = {
    ...attestation,
    ceremonyId: bogusId,
  };

  const result = await verify_principal_attestation(tamperedAttestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: tamperedAttestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-4`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
    recordNullifier: false,
  });
  assert.equal(result.valid, false, 'wrong-ceremony verify should fail');
  assert.equal(result.errorCode, 'AIP_ERR_032', `expected AIP_ERR_032, got ${result.errorCode}`);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 5: Expired epoch — epoch older than REJECT_PAST_MS, expect AIP_ERR_031
// ──────────────────────────────────────────────────────────────────────────

test('case 5: expired epoch (epoch = now - 6min)', async () => {
  // Use a real attestation but submit an epoch from >5min ago.
  const now = Math.floor(Date.now() / 1000);
  const expiredEpoch = now - Math.ceil(REJECT_PAST_MS / 1000) - 60;  // 1 min past the window

  // Forge an attestation with the expired epoch but a fresh principalId
  // and a random nonce. We don't need a real proof here — the epoch
  // check happens before proof verification, so the verifier will
  // return AIP_ERR_031 without invoking snarkjs.
  const tamperedAttestation = {
    proof:           { pi_a: ['0', '0', '1'], pi_b: [['0','0'],['0','0'],['1','0']], pi_c: ['0','0','1'], protocol: 'groth16', curve: 'bn128' },
    publicInputs:    { circuitOutput: '0', a_truncated_commitment_root: '0', b_truncated_nullifier: '0', c_unused: '0' },
    nullifier:       'a'.repeat(64),
    principalIdHash: 'b'.repeat(64),
    commitmentRoot:  'c'.repeat(64),
    ceremonyId:      AIP_CEREMONY_ID,
    provingSystemId: AIP_PROVING_SYSTEM_ID,
    epoch:           expiredEpoch,
    issuedAt:        new Date(expiredEpoch * 1000).toISOString(),
    metadata:        {},
  };

  const result = await verify_principal_attestation(tamperedAttestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: tamperedAttestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-5`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
    recordNullifier: false,
  });
  assert.equal(result.valid, false, 'expired-epoch verify should fail');
  assert.equal(result.errorCode, 'AIP_ERR_031', `expected AIP_ERR_031, got ${result.errorCode}`);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 6: Wrong Poseidon preimage (in-circuit) — forge a commitmentRoot
// that doesn't match the private (principalId, nonce, epoch) witness.
// ──────────────────────────────────────────────────────────────────────────

test('case 6: forged commitmentRoot (in-circuit reject)', async () => {
  const epoch = Math.floor(Date.now() / 1000) + 10;
  const attestation = await attest({
    principalId: `${SESSION_BASE}-6::forge`,
    issuerDid:    ISSUER_DID,
    epoch,
  });

  // Replace the proven commitmentRoot with a bogus one. The real
  // circuit constrains hasherCommitment.out === commitmentRoot in
  // quadratic equality, so a mismatch makes the witness unsatisfiable
  // and Groth16.verify returns false.
  const fakeCommitmentRoot = '1';  // any field element that isn't Poseidon(...)
  const tamperedAttestation = {
    ...attestation,
    publicInputs: {
      ...attestation.publicInputs,
      commitmentRoot: fakeCommitmentRoot,
    },
  };

  const result = await verify_principal_attestation(tamperedAttestation, {
    issuerDid:       ISSUER_DID,
    principalIdHash: tamperedAttestation.principalIdHash,
    sessionId:       `${SESSION_BASE}-6`,
    actorAgentType:  VERIFIER_AGENT_TYPE,
    recordNullifier: false,
  });
  assert.equal(result.valid, false, 'forged commitmentRoot should fail');
  assert.equal(result.errorCode, 'AIP_ERR_029', `expected AIP_ERR_029 (proof invalid), got ${result.errorCode}`);
  assert.match(result.reason, /verify returned false/i, 'reason should cite Groth16 verify failure, not an external mismatch');
});
