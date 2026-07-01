// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file ceremonyRegistry.js
 * @description AIP §5.3.3 trusted-setup ceremony registry + §5.3.1 proving
 * system allowlist. The registry is consulted by every
 * verify_principal_attestation() call: attestations referencing an
 * unknown ceremony or an unallowed proving system are rejected
 * with the structured error codes from §16.6.
 *
 * This is a *local* registry — sufficient for the single-process host
 * OS prototype. A multi-tenant deployment would replace this with
 * a network-fetched registry at the canonical AIP URL.
 *
 * Currently registered:
 *   - Ceremony:  aip-pots-v1         (PENDING — not yet held)
 *   - Proving:   groth16-bn254-v1     (ALLOWED — used by this impl)
 *
 * The spec mandates Halo2/BN254/IPA (`halo2-bn254-ipav1`). This
 * prototype uses Groth16 as a permitted variant per the new §5.3.7
 * Groth16 fallback note. When a JS Halo2 implementation matures,
 * add `halo2-bn254-ipav1` to PROVING_SYSTEMS and update attestation.js
 * to use it. The interface contract, ceremony binding, and nullifier
 * property are unchanged.
 *
 * @module aip/ceremonyRegistry
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

/**
 * @typedef {Object} Ceremony
 * @property {string}  id              - Canonical identifier (e.g. "aip-pots-v1")
 * @property {string}  status          - "PENDING" | "COMPLETE" | "TRANSCRIPT_VERIFIED"
 * @property {string}  setupDate       - ISO-8601; null if PENDING
 * @property {string}  transcriptUrl   - URL of the public transcript; null if PENDING
 * @property {string[]} contributingParties - known contributors (best-effort)
 */

/**
 * @typedef {Object} ProvingSystem
 * @property {string} id              - Canonical identifier (e.g. "groth16-bn254-v1")
 * @property {string} curve           - "bn254" | "bls12-381" | "secp256k1"
 * @property {string} scheme          - "groth16" | "plonk" | "halo2-ipav1"
 * @property {string} status          - "ALLOWED" | "DEPRECATED" | "EXPERIMENTAL"
 * @property {string} notes           - Human-readable notes
 */

/** @type {Ceremony[]} */
export const CEREMONIES = Object.freeze([
  {
    id:               'aip-pots-v1',
    status:           'PENDING',
    setupDate:        null,
    transcriptUrl:    null,
    contributingParties: [],
  },
]);

/** @type {ProvingSystem[]} */
export const PROVING_SYSTEMS = Object.freeze([
  {
    id:      'groth16-bn254-v1',
    curve:   'bn254',
    scheme:  'groth16',
    status:  'ALLOWED',
    notes:    'Used by host applications implementing AIP §5.3 attestation. snarkjs Groth16 over the BN254 scalar field. Permitted variant per AIP §5.3.7.',
  },
  // When a JS Halo2 implementation matures:
  // {
  //   id:      'halo2-bn254-ipav1',
  //   curve:   'bn254',
  //   scheme:  'halo2-ipav1',
  //   status:  'ALLOWED',
  //   notes:   'AIP §5.3.1 mandatory profile. Not yet implemented in JS.',
  // },
]);

/**
 * Check whether a ceremony is registered.
 * @param {string} ceremonyId
 * @returns {boolean}
 */
export function isCeremonyRegistered(ceremonyId) {
  if (!ceremonyId || typeof ceremonyId !== 'string') return false;
  return CEREMONIES.some(c => c.id === ceremonyId);
}

/**
 * Check whether a proving system is currently allowed.
 * @param {string} systemId
 * @returns {boolean}
 */
export function isProvingSystemAllowed(systemId) {
  if (!systemId || typeof systemId !== 'string') return false;
  return PROVING_SYSTEMS.some(s => s.id === systemId && s.status === 'ALLOWED');
}

/**
 * Fetch the full ceremony record.
 * @param {string} ceremonyId
 * @returns {Ceremony|null}
 */
export function getCeremony(ceremonyId) {
  return CEREMONIES.find(c => c.id === ceremonyId) || null;
}

/**
 * Fetch the full proving system record.
 * @param {string} systemId
 * @returns {ProvingSystem|null}
 */
export function getProvingSystem(systemId) {
  return PROVING_SYSTEMS.find(s => s.id === systemId) || null;
}

/**
 * List ceremonies (returns a copy so callers can't mutate the registry).
 * @returns {Ceremony[]}
 */
export function listCeremonies() {
  return CEREMONIES.map(c => ({ ...c, contributingParties: [...c.contributingParties] }));
}

/**
 * List proving systems (returns a copy).
 * @returns {ProvingSystem[]}
 */
export function listProvingSystems() {
  return PROVING_SYSTEMS.map(s => ({ ...s }));
}

export default {
  CEREMONIES,
  PROVING_SYSTEMS,
  isCeremonyRegistered,
  isProvingSystemAllowed,
  getCeremony,
  getProvingSystem,
  listCeremonies,
  listProvingSystems,
};
