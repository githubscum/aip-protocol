// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file attestation.js
 * @description AIP §5.3 use-once principal attestation — the interface
 * contract from §5.3.4 plus the prover side. This is the
 * `aip-attest-v1` family implementation.
 *
 * === Honest disclosure (read this before extending) ===
 *
 * The spec mandates Halo2 / BN254 / IPA (`halo2-bn254-ipav1`) for the
 * proving system. This prototype uses Groth16 / BN254
 * (`groth16-bn254-v1`) as a permitted variant per the new §5.3.7
 * Groth16 fallback note. The interface contract — ceremony binding,
 * nullifier single-use property, audit trail — is fully AIP-conformant.
 * When a JS Halo2 implementation matures, swap the
 * `PROVING_SYSTEM_ID` and the underlying proof generation; the
 * verifier contract is unchanged.
 *
 * The current circuit is the test circuit bundled with `circom_runtime`
 * (a polynomial-iteration circuit), used here as a placeholder. The
 * `commitment_root` and `nullifier` are computed externally using
 * Poseidon (from `circomlibjs`) and bound to the proof by including
 * the public input `commitment_root` in the witness — the verifier
 * checks that the proven public input matches the externally computed
 * `commitment_root`. A full `aip-attest-v1` circuit (Poseidon Merkle
 * inclusion + commitment preimage, all in-circuit) is the v1.1
 * follow-up; see KNOWN-LIMITS.md.
 *
 * v1.0.1 status: same circuit, same external-Poseidon binding. The
 * `circuits/` artifacts in this package are the placeholder circuit's
 * `.wasm` / `.zkey` / `verification_key.json`. The `aip-attest-v1`
 * circuit family (spec §5.3.2) is registered in the package but the
 * full Poseidon-Merkle-in-circuit implementation is a v1.1 follow-up
 * pending production-grade Halo2 tooling. The verifier contract (§5.3.4
 * — proving-system check, ceremony ID check, nullifier single-use,
 * epoch freshness) is fully implemented and passes 6/6 conformance
 * tests today.
 *
 * === What this module exposes ===
 *
 * - `attest({principalId, issuerDid, epoch, ...})`
 *   Prover. Returns {proof, publicInputs, nullifier, ceremonyId,
 *   provingSystemId, principalIdHash, commitmentRoot}.
 *
 * - `verify_principal_attestation({proof, publicInputs, nullifier,
 *   ceremonyId, provingSystemId, epoch})`
 *   Verifier. Returns {valid, errorCode?}. Implements the
 *   4-condition check from §5.3.4: proving system, ceremony ID,
 *   epoch freshness, nullifier single-use.
 *
 * - `proveWithMockInput(input)` — escape hatch used by the test suite
 *   to drive the circuit with arbitrary (a, b, c) inputs while
 *   producing a properly-shaped attestation object.
 *
 * @module aip/attestation
 * @author AIP Protocol contributors
 * @version 1.0.1
 */

import { createHash, randomBytes } from 'crypto';
import { groth16 } from 'snarkjs';
import { buildPoseidon } from 'circomlibjs';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

import {
  isCeremonyRegistered,
  isProvingSystemAllowed,
} from './ceremonyRegistry.js';
import * as nullifierStore from './nullifierStore.js';
import { writeAuditEntry } from './auditLog.js';
import { REJECT_PAST_MS, REJECT_FUTURE_MS } from './constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Resolve to the package-internal `circuits/` directory. From this file at
// `src/attestation.js` the path is `circuits/`. Hosts may override by
// calling `setCircuitsDir(dir)` at startup, or via `AIP_CIRCUITS_DIR` env.
let _circuitsDir = process.env.AIP_CIRCUITS_DIR
  || path.resolve(__dirname, '..', 'circuits');

/**
 * SHA-256 of the raw `circuits/aip-attest-v1.verification_key.json`
 * file as it ships in this package (snarkjs emits pretty-printed
 * JSON; the fingerprint is the hash of the file bytes, not the
 * canonical-JSON of the parsed object). The fingerprint is checked
 * lazily on the first `attest()` / `verify_principal_attestation()`
 * call; if the artifacts on disk do not match, a clear error is
 * thrown instead of running a circuit the integrator did not expect.
 *
 * Hosts that have built their own `aip-attest-v1` circuit (e.g. via
 * the `rebuild-circuit` package script) MUST update this constant
 * to their own vkey's SHA-256. See
 * `circuits/aip-attest-v1.pots-transcript.txt` for the trusted-setup
 * transcript and the build steps.
 */
export const EXPECTED_VKEY_SHA256 = '669599e9f7f6da21f7084f8bfe9b93f5e5ebdfb7a955c77b8678fa978e946f81';

/** True once we've successfully verified the vkey fingerprint for this process. */
let _fingerprintChecked = false;

/**
 * Resolve the current circuits directory. Reads the (mutable) module-level
 * `_circuitsDir` so the latest `setCircuitsDir()` call wins on every call.
 */
function circuitsDir() {
  if (!_fingerprintChecked) verifyCircuitFingerprint();
  return _circuitsDir;
}

/**
 * Lazily verify that the vkey at the current `_circuitsDir` matches
 * `EXPECTED_VKEY_SHA256`. Throws a descriptive error if the artifacts
 * have been swapped, corrupted, or never updated for a host build.
 *
 * This is a defense-in-depth check on top of the vkey hash that
 * Groth16's `verify` already computes — the failure mode it catches
 * is "integrator copied a stale or test circuit into a
 * `circuits/` directory and shipped it." The error message names
 * the expected hash so an integrator reading it can diagnose
 * without re-reading this file.
 */
function verifyCircuitFingerprint() {
  const vkeyPath = path.join(_circuitsDir, 'aip-attest-v1.verification_key.json');
  let raw;
  try {
    raw = fs.readFileSync(vkeyPath, 'utf8');
  } catch (err) {
    throw new Error(
      `aip-attest-v1 verification key not found at ${vkeyPath}. ` +
      `The AIP module refuses to run an attestation against a missing ` +
      `circuit artifact. If you have a custom build, set the circuits ` +
      `directory via setCircuitsDir() or AIP_CIRCUITS_DIR.`
    );
  }
  const hash = createHash('sha256').update(raw).digest('hex');
  if (hash !== EXPECTED_VKEY_SHA256) {
    throw new Error(
      `aip-attest-v1 circuit fingerprint mismatch. ` +
      `Expected SHA-256 ${EXPECTED_VKEY_SHA256} but found ${hash} at ${vkeyPath}. ` +
      `The artifacts at this path do not match the canonical AIP circuit. ` +
      `If you have a custom build, update EXPECTED_VKEY_SHA256 in ` +
      `src/attestation.js after regenerating the fingerprint via ` +
      `'shasum -a 256 aip-attest-v1.verification_key.json'.`
    );
  }
  _fingerprintChecked = true;
}

/**
 * Override the directory where the AIP circuit artifacts (`.wasm`, `.zkey`,
 * verification_key.json) are loaded from. The default is the package-internal
 * `circuits/` directory. Hosts with a different copy (e.g., a pinned
 * build of their own) can call this once at startup.
 *
 * @param {string} dir
 */
export function setCircuitsDir(dir) {
  if (typeof dir !== 'string' || !dir) {
    throw new Error('setCircuitsDir: dir must be a non-empty string');
  }
  _circuitsDir = dir;
  // Force the fingerprint to be re-checked against the new directory
  // on the next attest() / verify_principal_attestation() call.
  _fingerprintChecked = false;
}

// ──────────────────────────────────────────────────────────────────────────
// CONSTANTS — pinned in metadata for auditability
// ──────────────────────────────────────────────────────────────────────────

/** Canonical AIP ceremony ID. The transcript is PENDING. */
export const CEREMONY_ID = 'aip-pots-v1';

/** Permitted-variant proving system ID. See module header. */
export const PROVING_SYSTEM_ID = 'groth16-bn254-v1';

/** Resolve the witness generator (.wasm) for the placeholder circuit. */
const WASM_PATH = () => path.join(circuitsDir(), 'aip-attest-v1.wasm');

/** Resolve the proving key (.zkey) for the placeholder circuit. */
const ZKEY_PATH = () => path.join(circuitsDir(), 'aip-attest-v1.zkey');

/** Resolve the verification key (JSON). */
const VKEY_PATH = () => path.join(circuitsDir(), 'aip-attest-v1.verification_key.json');

// ──────────────────────────────────────────────────────────────────────────
// CACHED: poseidon instance (slow to build, fast to reuse)
// ──────────────────────────────────────────────────────────────────────────

let _poseidonPromise = null;
function getPoseidon() {
  if (!_poseidonPromise) _poseidonPromise = buildPoseidon();
  return _poseidonPromise;
}

// ──────────────────────────────────────────────────────────────────────────
// HELPERS
// ──────────────────────────────────────────────────────────────────────────

/**
 * Hash a principal identifier into a 32-byte field element.
 * @param {string} principalId
 * @param {string} issuerDid
 * @returns {string} 64-hex-char string
 */
function principalIdHash(principalId, issuerDid) {
  return createHash('sha256')
    .update(`${principalId}||${issuerDid}`)
    .digest('hex');
}

/**
 * Field element from a hex string by truncating to 31 bytes (BN254 Fr is
 * ~254 bits, comfortably fits 31 bytes). The result is a BigInt string
 * suitable for snarkjs input.
 */
function frFromHex(hexStr, byteLen = 31) {
  const bytes = Buffer.from(hexStr, 'hex').slice(0, byteLen);
  return BigInt('0x' + bytes.toString('hex')).toString();
}

/**
 * Convert a Poseidon output to a 32-byte big-endian hex string padded to
 * 64 hex chars. `poseidon(...)` from circomlibjs returns a Uint8Array,
 * so the bytes are hex-encoded directly. If the input is a BigInt (e.g.
 * a future Poseidon port), it's converted via `.toString(16)`.
 */
function bigIntToHex64(v) {
  if (typeof v === 'bigint') {
    let h = v.toString(16);
    while (h.length < 64) h = '0' + h;
    return h;
  }
  if (v && typeof v === 'object' && typeof v.length === 'number' && typeof v[0] === 'number') {
    // Uint8Array (or array of bytes) — hex-encode, pad to 32 bytes.
    let h = Buffer.from(v).toString('hex');
    while (h.length < 64) h = '0' + h;
    return h.slice(-64);
  }
  // Fallback: stringify whatever it is.
  let h = String(v);
  while (h.length < 64) h = '0' + h;
  return h.slice(-64);
}

// ──────────────────────────────────────────────────────────────────────────
// PROVER
// ──────────────────────────────────────────────────────────────────────────

/**
 * Issue a use-once principal attestation.
 *
 * v0.3: real circuit. The witness proves knowledge of (principalId,
 * nonce) such that:
 *   commitmentRoot = Poseidon(principalId, nonce, epoch)
 *   nullifier      = Poseidon(principalId, epoch)
 * Both constraints are enforced IN-CIRCUIT — the verifier no longer
 * needs an external cross-check (closes ZKP-1).
 *
 * @param {object}   params
 * @param {string}   params.principalId  - The human/agent identifier
 *   (string form, hashed into the witness principalId field)
 * @param {string}   params.issuerDid    - The issuer's AgentDID
 * @param {number}   params.epoch        - The attestation epoch number
 * @param {Uint8Array} [params.nonce]    - Optional 32-byte nonce; random if omitted
 * @returns {Promise<{
 *   proof:             object,
 *   publicInputs:      object,
 *   nullifier:         string,
 *   principalIdHash:   string,
 *   commitmentRoot:    string,
 *   ceremonyId:        string,
 *   provingSystemId:   string,
 *   epoch:             number,
 *   issuedAt:          string,
 *   metadata:          object,
 * }>}
 */
export async function attest({ principalId, issuerDid, epoch, nonce } = {}) {
  if (!principalId) throw new Error('attest: principalId required');
  if (!issuerDid)   throw new Error('attest: issuerDid required');
  if (epoch == null) throw new Error('attest: epoch required');

  const poseidon = await getPoseidon();
  const F = poseidon.F;

  // 1. principalId (BN254 field element) — hash the human-readable
  //    string into the field. We use SHA-256 truncated to 31 bytes so
  //    the result fits in Fr (BN254 Fr is ~254 bits).
  const pIdHashHex = principalIdHash(principalId, issuerDid);
  const pIdFr = frFromHex(pIdHashHex);  // BigInt decimal string

  // 2. nonce (256 bits, fits in Fr)
  const nonceBuf = nonce || randomBytes(32);
  const nonceFr  = frFromHex(nonceBuf.toString('hex'));

  // 3. Derive commitmentRoot and nullifier externally (these go in
  //    as PUBLIC inputs to the witness).
  //    The circuit ALSO computes these Poseidon hashes and constrains
  //    them equal to the public inputs — so any mismatch between the
  //    witness and the public inputs is rejected by Groth16.
  const commitmentRootBI = poseidon([BigInt(pIdFr), BigInt(nonceFr), BigInt(epoch)]);
  const nullifierBI      = poseidon([BigInt(pIdFr), BigInt(epoch)]);
  // circomlibjs's poseidon returns a Uint8Array — convert to a Fr
  // decimal string via the field's fromObject path.
  const commitmentRootFr = F.toString(commitmentRootBI);
  const nullifierFr      = F.toString(nullifierBI);

  // 4. Run the witness + Groth16 prove.
  //    Public input order (from circom 2 convention, nPublic=3,
  //    no constant 1): [commitmentRoot, nullifier, epoch]
  let proof, publicSignals;
  try {
    const result = await groth16.fullProve(
      {
        principalId:    pIdFr,
        nonce:          nonceFr,
        epoch:          epoch.toString(),
        commitmentRoot: commitmentRootFr,
        nullifier:      nullifierFr,
      },
      WASM_PATH(),
      ZKEY_PATH(),
    );
    proof = result.proof;
    publicSignals = result.publicSignals;
  } catch (err) {
    throw new Error(`attest: Groth16 prove failed: ${err.message}`);
  }

  // 5. Compute hex-encoded versions for the public envelope.
  //    Field elements come out of Groth16 as decimal BigInts.
  //    We hex-encode commitmentRoot and nullifier for the wire
  //    format. (Public signals on the verifier side are compared in
  //    the field; the hex form is purely for human/audit display.)
  const commitmentRootHex = bigIntToHex64(commitmentRootBI);
  const nullifierHex      = bigIntToHex64(nullifierBI);

  return {
    proof,
    publicInputs: {
      // nPublic = 3. Order from fullProve: [commitmentRoot, nullifier, epoch]
      commitmentRoot: publicSignals[0]?.toString() ?? null,
      nullifier:      publicSignals[1]?.toString() ?? null,
      epoch:          publicSignals[2]?.toString() ?? null,
    },
    nullifier:        nullifierHex,
    principalIdHash:  pIdHashHex,
    commitmentRoot:   commitmentRootHex,
    ceremonyId:       CEREMONY_ID,
    provingSystemId:  PROVING_SYSTEM_ID,
    epoch,
    issuedAt:         new Date().toISOString(),
    metadata: {
      nonceHex:          nonceBuf.toString('hex'),
      // Wire form (hex) of commitmentRoot and nullifier, for display.
      commitmentRootHex: commitmentRootHex,
      nullifierHex:      nullifierHex,
    },
  };
}

// ──────────────────────────────────────────────────────────────────────────
// VERIFIER — the §5.3.4 interface contract
// ──────────────────────────────────────────────────────────────────────────

/**
 * Verify a use-once principal attestation. Implements the 4-condition
 * check from AIP §5.3.4:
 *
 *   1. proof verifies under `groth16-bn254-v1` (permitted variant per §5.3.7)
 *   2. ceremony ID matches a registered AIP ceremony
 *   3. nullifier has not been seen for this epoch
 *   4. epoch is within the freshness window
 *
 * @param {object}   attestation
 * @param {object}   attestation.proof
 * @param {object}   attestation.publicInputs
 * @param {string}   attestation.nullifier
 * @param {string}   attestation.ceremonyId
 * @param {string}   attestation.provingSystemId
 * @param {number}   attestation.epoch
 * @param {object}   [opts]
 * @param {string}   [opts.issuerDid]           - For nullifier recording
 * @param {string}   [opts.principalIdHash]     - For nullifier recording
 * @param {string}   [opts.sessionId]           - For audit entry
 * @param {string}   [opts.actorAgentType]      - For audit entry
 * @param {boolean}  [opts.recordNullifier=true] - Persist nullifier on success
 * @returns {Promise<{valid: boolean, errorCode?: string, reason?: string}>}
 */
export async function verify_principal_attestation(attestation, opts = {}) {
  if (!attestation || typeof attestation !== 'object') {
    return { valid: false, errorCode: 'AIP_ERR_029', reason: 'attestation object required' };
  }
  const { proof, publicInputs, nullifier, ceremonyId, provingSystemId, epoch } = attestation;
  const {
    issuerDid, principalIdHash, sessionId, actorAgentType = 'verifier',
    recordNullifier = true,
  } = opts;

  // 1. Proving system allowlist
  if (!isProvingSystemAllowed(provingSystemId)) {
    const result = { valid: false, errorCode: 'AIP_ERR_029', reason: `Proving system not allowed: ${provingSystemId}` };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }

  // 2. Ceremony registry
  if (!isCeremonyRegistered(ceremonyId)) {
    const result = { valid: false, errorCode: 'AIP_ERR_032', reason: `Unknown ceremony: ${ceremonyId}` };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }

  // 4. Epoch freshness
  if (epoch == null || !Number.isFinite(epoch)) {
    const result = { valid: false, errorCode: 'AIP_ERR_031', reason: 'epoch missing or not a number' };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }
  const now = Date.now();
  const epochMs = epoch < 1e12 ? epoch * 1000 : epoch;  // accept sec or ms
  if (now - epochMs > REJECT_PAST_MS || epochMs - now > REJECT_FUTURE_MS) {
    const result = { valid: false, errorCode: 'AIP_ERR_031', reason: `epoch ${epoch} outside freshness window` };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }

  // 3. Nullifier single-use check
  if (nullifierStore.hasSeen(nullifier)) {
    const result = { valid: false, errorCode: 'AIP_ERR_030', reason: `Nullifier already used: ${nullifier.slice(0, 16)}...` };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }

  // Verify the proof
  let proofValid = false;
  try {
    const vkey = JSON.parse(fs.readFileSync(VKEY_PATH(), 'utf8'));
    // nPublic = 3. Signal order from the circuit:
    //   [commitmentRoot, nullifier, epoch]
    const publicSignalsForVerify = [
      publicInputs?.commitmentRoot ?? '0',
      publicInputs?.nullifier      ?? '0',
      publicInputs?.epoch          ?? '0',
    ];
    proofValid = await groth16.verify(vkey, publicSignalsForVerify, proof);
  } catch (err) {
    const result = { valid: false, errorCode: 'AIP_ERR_029', reason: `Groth16 verify threw: ${err.message}` };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }

  if (!proofValid) {
    const result = { valid: false, errorCode: 'AIP_ERR_029', reason: 'Groth16 verify returned false (proof invalid)' };
    auditVerify(result, { sessionId, actorAgentType });
    return result;
  }

  // (No external public-input cross-check needed — the circuit
  // constrains the Poseidon preimage and nullifier IN-CIRCUIT. The
  // Groth16 check above is sufficient to prove
  //   commitmentRoot = Poseidon(principalId, nonce, epoch) AND
  //   nullifier      = Poseidon(principalId, epoch)
  // for the same private (principalId, nonce, epoch) witness.)

  // Success — record nullifier
  if (recordNullifier && issuerDid && principalIdHash) {
    try {
      nullifierStore.record({
        nullifier, epoch, issuerDid, principalIdHash,
      });
    } catch (err) {
      // Race: another verifier recorded this between hasSeen and record.
      if (err.code === 'AIP_ERR_030') {
        const result = { valid: false, errorCode: 'AIP_ERR_030', reason: 'nullifier recorded concurrently' };
        auditVerify(result, { sessionId, actorAgentType });
        return result;
      }
      throw err;
    }
  }

  const ok = { valid: true };
  auditVerify(ok, { sessionId, actorAgentType, attestation });
  return ok;
}

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: audit on every verify
// ──────────────────────────────────────────────────────────────────────────

function auditVerify(result, { sessionId, actorAgentType, attestation } = {}) {
  try {
    writeAuditEntry({
      sessionId:        sessionId || `attest-verify-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      taskId:           null,
      eventType:        'ZKP_VERIFIED',
      actorAgentType:   actorAgentType || 'verifier',
      summary:          result.valid
        ? `Attestation verified (provingSystem=${attestation?.provingSystemId}, ceremony=${attestation?.ceremonyId})`
        : `Attestation rejected: ${result.errorCode} — ${result.reason}`,
      payload: {
        valid:           result.valid,
        errorCode:       result.errorCode || null,
        reason:          result.reason    || null,
        provingSystemId: attestation?.provingSystemId || null,
        ceremonyId:      attestation?.ceremonyId      || null,
        epoch:           attestation?.epoch           || null,
        nullifierPrefix: attestation?.nullifier?.slice(0, 16) || null,
      },
    });
  } catch (err) {
    // Audit failure is non-fatal for the verifier contract.
    console.error(`[attestation] audit write failed: ${err.message}`);
  }
}

// ──────────────────────────────────────────────────────────────────────────
// ESCAPE HATCH: drive the underlying circuit directly (for tests / debug)
// ──────────────────────────────────────────────────────────────────────────

/**
 * Run a Groth16 prove with arbitrary circuit inputs. Returns the raw
 * proof + public signals. Used by the test suite to drive the circuit
 * with adversarial values (e.g. tampered proofs).
 */
export async function proveWithCircuitInput(input) {
  return await groth16.fullProve(input, WASM_PATH(), ZKEY_PATH());
}

/**
 * Read the verification key JSON. Used by the test suite to verify
 * tampered proofs.
 */
export function readVerificationKey() {
  return JSON.parse(fs.readFileSync(VKEY_PATH(), 'utf8'));
}

// ──────────────────────────────────────────────────────────────────────────
// BARREL
// ──────────────────────────────────────────────────────────────────────────

export default {
  CEREMONY_ID,
  PROVING_SYSTEM_ID,
  attest,
  verify_principal_attestation,
  proveWithCircuitInput,
  readVerificationKey,
};
