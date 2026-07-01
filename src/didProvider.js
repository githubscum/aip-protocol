// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file didProvider.js
 * @description AIP v1.0 — Dependency-Injection seam for the host application's
 * identity provider. The AIP module is product-neutral: it does not know
 * who the principal is, where keys are stored, or which controller governs
 * an agent. The host application supplies a DIDProvider that the AIP module
 * calls.
 *
 * Migration path from the pre-split, monolithic deployment:
 *   Before:  aip/auditLog.js  →  import { getDID, sign } from '<host-bindings>.js'
 *   After:   aip/auditLog.js  →  import { getDIDProvider } from './didProvider.js'
 *                              const { getDID, sign } = getDIDProvider();
 *
 * Host applications call setDIDProvider() once at module load to wire their
 * identity defaults. A test harness may register a stub provider that uses
 * in-memory keys.
 *
 * This file MUST NOT import any host-specific code. It is the
 * brand-neutrality contract for the AIP module.
 *
 * @module aip/didProvider
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

/**
 * @typedef {Object} AgentDIDRecord
 * @property {string} did
 * @property {string} agentType
 * @property {string} [privateKeyPem]   - PKCS8 encoded Ed25519 (only if
 *   the provider stores keys locally; remote providers may omit this)
 * @property {string} [publicKeyPem]    - SPKI encoded Ed25519
 * @property {object} document          - AIP §5.2 DID document
 * @property {string} created
 * @property {string} updated
 * @property {string|null} [revokedAt]
 */

/**
 * @typedef {Object} DIDProvider
 * @property {(agentType: string) => AgentDIDRecord} getDID
 *   Get or create the AgentDID for an agent type. The provider is
 *   responsible for identity defaults (controller, owner, audit
 *   endpoint) and key storage/rotation. AIP never sees the
 *   controller string.
 * @property {(agentType: string, payloadBytes: Buffer|Uint8Array|string) => string} sign
 *   Sign a payload with the agent's private key. Returns base64url.
 * @property {(agentType: string, signatureB64Url: string, payloadBytes: Buffer|Uint8Array|string) => boolean} verify
 *   Verify a signature with the agent's public key. Returns boolean.
 * @property {() => {id: string, commitment: string}} [getPrincipal]
 *   Return the host application's principal identity. Used by the
 *   handshake to build the principalProof's public inputs. Optional
 *   in providers that don't need ZK attestation (the handshake falls
 *   back to a non-ZK mode in that case).
 */

/**
 * @typedef {Object} DataStore
 * @property {(name: string) => Promise<string|null>} read
 *   Read a named resource (e.g. 'audit.jsonl', 'dids.json'). Returns
 *   the content as a string, or null if absent. Implementations may
 *   read from disk, S3, an in-memory map, etc.
 * @property {(name: string, line: string) => Promise<void>} append
 *   Append a line to a named resource (e.g. for an append-only JSONL
 *   audit log). Implementations are expected to be atomic per-line.
 * @property {(name: string, content: string) => Promise<void>} write
 *   Replace the content of a named resource.
 */

// ──────────────────────────────────────────────────────────────────────────
// MODULE STATE
// ──────────────────────────────────────────────────────────────────────────

/** @type {DIDProvider|null} */
let _didProvider = null;

/** @type {DataStore|null} */
let _dataStore = null;

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: setDIDProvider
// ──────────────────────────────────────────────────────────────────────────

/**
 * Register the host application's DIDProvider. Call once at startup.
 *
 * The AIP module calls into the provider for every getDID / sign / verify
 * operation. The provider is the only place in the system that knows the
 * controller DID, the principal block (owner name/org/commitment), and
 * the audit endpoint.
 *
 * @param {DIDProvider} provider
 */
export function setDIDProvider(provider) {
  if (!provider || typeof provider !== 'object') {
    throw new Error('setDIDProvider: provider object required');
  }
  if (typeof provider.getDID !== 'function') {
    throw new Error('setDIDProvider: provider.getDID must be a function');
  }
  if (typeof provider.sign !== 'function') {
    throw new Error('setDIDProvider: provider.sign must be a function');
  }
  if (typeof provider.verify !== 'function') {
    throw new Error('setDIDProvider: provider.verify must be a function');
  }
  _didProvider = provider;
}

/**
 * Get the currently-registered DIDProvider. Throws if no provider has
 * been registered — this is a hard fail-by-design: the AIP module
 * refuses to construct a DID or sign an envelope without an explicit
 * provider (no silent fallback to a developer's name).
 *
 * @returns {DIDProvider}
 */
export function getDIDProvider() {
  if (!_didProvider) {
    throw new Error(
      'AIP: no DIDProvider registered. Call setDIDProvider() at startup ' +
      'before any AIP operation. The AIP module is product-neutral and ' +
      'does not supply identity defaults.'
    );
  }
  return _didProvider;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: setDataStore / getDataStore
// ──────────────────────────────────────────────────────────────────────────

/**
 * Register the host application's DataStore. The AIP module reads and
 * writes its audit log, nullifier store, and local DID registry through
 * this seam.
 *
 * If no DataStore is registered, the AIP module falls back to a
 * filesystem-backed implementation rooted at the AIP package directory
 * (for backward compatibility with deployments that have not yet
 * adopted the DI seam). Production deployments SHOULD register a
 * DataStore so the file paths are host-controlled.
 *
 * @param {DataStore} store
 */
export function setDataStore(store) {
  if (!store || typeof store !== 'object') {
    throw new Error('setDataStore: store object required');
  }
  if (typeof store.read !== 'function') {
    throw new Error('setDataStore: store.read must be a function');
  }
  if (typeof store.append !== 'function') {
    throw new Error('setDataStore: store.append must be a function');
  }
  if (typeof store.write !== 'function') {
    throw new Error('setDataStore: store.write must be a function');
  }
  _dataStore = store;
}

/**
 * Get the currently-registered DataStore. Returns null if no DataStore
 * has been registered; AIP modules that need storage check this and
 * fall back to a filesystem default (still inside the package, so the
 * file paths are deterministic).
 *
 * @returns {DataStore|null}
 */
export function getDataStore() {
  return _dataStore;
}

// ──────────────────────────────────────────────────────────────────────────
// TEST HOOKS — for *.test.js files only
// ──────────────────────────────────────────────────────────────────────────

/**
 * Reset all module state. ONLY for use in *.test.js files. Production
 * code should never import this. Lets a test start with a clean slate
 * before registering a stub provider.
 */
export function _resetForTest() {
  _didProvider = null;
  _dataStore = null;
}

// Default export
export default {
  setDIDProvider,
  getDIDProvider,
  setDataStore,
  getDataStore,
  _resetForTest,
};
