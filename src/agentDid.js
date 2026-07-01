// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file agentDid.js
 * @description AIP v1.0 §5 Identity Model: AgentDID generation, persistence,
 * and Ed25519 signing. Conforms to W3C DID v1.0 specification with the
 * AIP-specific method: did:aip:{namespace}:{agentId}.
 *
 * Each AIP-conformant agent has a unique AgentDID document declared in
 * §5.2 schema. We persist dids + keypairs to a JSON file (single-file
 * local registry, suitable for local-only conformance). The path
 * defaults to the package-internal `aip_dids.json` next to this file;
 * hosts may override with `AIP_DIDS_PATH`.
 *
 * Per AIP §3.4 Sovereign Identity, key rotation is permitted but the DID
 * never changes. Per §5.5, rotation grace period is 24 hours.
 *
 * @module aip/agentDid
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import {
  generateKeyPairSync,
  sign as edSign,
  verify as edVerify,
  createPrivateKey,
  createPublicKey,
} from 'crypto';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  AIP_VERSION,
  AIP_NAMESPACE,
  KEY_TYPE_ED25519,
  AGENT_CAPABILITIES,
  capabilitiesFor,
  MAX_DELEGATION_DEPTH_DEFAULT,
} from './constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Package-internal default path; hosts can override via AIP_DIDS_PATH.
const DEFAULT_STORE  = path.join(__dirname, '..', 'aip_dids.json');
const DID_STORE_PATH = process.env.AIP_DIDS_PATH || DEFAULT_STORE;

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §5.2 schema-faithful)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} AgentDIDDocument
 * @property {string}   did
 * @property {string}   version
 * @property {string}   controller
 * @property {{name: string, org: string, contactProof: string}} owner
 * @property {Array<{id: string, type: string, publicKeyMultibase: string}>} publicKey
 * @property {string[]} capabilityVector
 * @property {{allowedDelegators: string[], maxDelegationDepth: number}} delegationScope
 * @property {string}   auditEndpoint
 * @property {string}   created       ISO 8601
 * @property {string}   updated       ISO 8601
 */

/**
 * @typedef {Object} AgentDIDRecord
 * @property {string}   did
 * @property {string}   agentType
 * @property {string}   privateKeyPem   PKCS8 encoded Ed25519
 * @property {string}   publicKeyPem    SPKI encoded Ed25519
 * @property {AgentDIDDocument} document
 * @property {string}   created
 * @property {string}   updated
 * @property {string|null} revokedAt    Set when key rotation begins; grace period 24h
 */

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: file-system helpers
// ──────────────────────────────────────────────────────────────────────────

function loadStore() {
  try {
    const raw = fs.readFileSync(DID_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { dids: {} };
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return { dids: {} };
    throw new Error(`Failed to load AIP DID store at ${DID_STORE_PATH}: ${err.message}`);
  }
}

function saveStore(store) {
  const dir = path.dirname(DID_STORE_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DID_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: Ed25519 helpers + multibase encoding (W3C DID spec)
// ──────────────────────────────────────────────────────────────────────────

function generateEd25519KeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicKeyPem:  publicKey.export({ type: 'spki', format: 'pem' }),
  };
}

/**
 * Convert a SPKI Ed25519 PEM public key to multibase (z6Mk...) per W3C DID spec.
 * Strips the SPKI ASN.1 prefix to leave the 32 raw bytes, then prepends the
 * ed25519-pub multicodec header (0xED 0x01) and base58btc-encodes with the 'z' prefix.
 *
 * For v0.1 we use a slightly different but spec-equivalent representation:
 *   z + base58btc(0xED 0x01 || raw32)
 * This is the standard "Ed25519VerificationKey2020" multibase form.
 */
function publicKeyToMultibase(publicKeyPem) {
  // Extract the 32 raw bytes from the SPKI structure
  const keyObj = createPublicKey(publicKeyPem);
  // raw 32 bytes for Ed25519 per RFC 8410 §3
  // Node's KeyObject doesn't expose raw bytes directly via DER; use SPKI
  // and strip the leading 12 bytes (Ed25519 SPKI prefix) leaving the 32-byte key.
  const spki = keyObj.export({ type: 'spki', format: 'der' });
  // Der-prefix for Ed25519 is 12 bytes (0x30 0x2e 0x30 0x05 0x06 0x03 0x2b 0x65 0x70 0x03 0x21 0x00)
  const DER_PREFIX_LEN = 12;
  if (spki.length !== DER_PREFIX_LEN + 32) {
    throw new Error(`Unexpected SPKI length for Ed25519: ${spki.length} bytes`);
  }
  const raw32 = spki.slice(DER_PREFIX_LEN);
  const multicodec = Buffer.concat([Buffer.from([0xed, 0x01]), Buffer.from(raw32)]);
  return 'z' + base58btcEncode(multicodec);
}

/**
 * Minimal base58btc (Bitcoin/IPFS alphabet) encoder for the multibase 'z' prefix.
 * Alphabet: '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
 */
const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58btcEncode(buf) {
  // Convert bytes to a BigInt
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  // Count leading zero bytes — each becomes a leading '1'
  let leadingZeros = 0;
  for (const b of buf) {
    if (b === 0) leadingZeros++;
    else break;
  }
  // Encode the integer to base58
  let result = '';
  while (n > 0n) {
    const r = Number(n % 58n);
    result = B58_ALPHABET[r] + result;
    n = n / 58n;
  }
  for (let i = 0; i < leadingZeros; i++) result = '1' + result;
  return result;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ──────────────────────────────────────────────────────────────────────────

/**
 * Get the existing AgentDID for an agent type, or create one if absent.
 *
 * The AIP module is product-neutral: it does NOT hardcode any specific
 * controller, owner, or audit endpoint. All identity metadata must be
 * supplied by the caller. The module refuses to construct a DID without
 * an explicit `controller`, `owner`, and `auditEndpoint` so a public
 * release cannot accidentally attribute a developer's principal.
 *
 * In practice, callers should not invoke this function directly. They
 * should register a DIDProvider with `setDIDProvider()` at startup and
 * call `getDIDProvider().getDID(agentType)` instead. This function is
 * the underlying "bare" API used by host-side DIDProvider implementations.
 *
 * @param {string} agentType - Logical agent name (e.g. 'researcher', 'builder')
 * @param {object} options
 * @param {string} options.controller    - Controller DID. REQUIRED.
 * @param {object} options.owner         - {name, org, contactProof}. REQUIRED.
 * @param {string} options.auditEndpoint - URL of the audit endpoint. REQUIRED.
 * @returns {AgentDIDRecord}
 */
export function getOrCreateAgentDID(agentType, options = {}) {
  if (!agentType || typeof agentType !== 'string') {
    throw new Error('agentType is required');
  }
  const store = loadStore();
  const existing = Object.values(store.dids).find(d => d.agentType === agentType);
  if (existing) return existing;

  // Generate new
  const id = `${agentType}-${randomUUID().split('-')[0]}`;
  const did = `did:aip:${AIP_NAMESPACE}:${id}`;
  const controller    = requireOption('controller',    options.controller);
  const owner         = requireOwner(options.owner);
  const auditEndpoint = requireOption('auditEndpoint', options.auditEndpoint);

  const { privateKeyPem, publicKeyPem } = generateEd25519KeyPair();
  const now = new Date().toISOString();

  const record = {
    did,
    agentType,
    privateKeyPem,
    publicKeyPem,
    created: now,
    updated: now,
    revokedAt: null,
    document: buildDocument({
      did,
      controller,
      owner,
      auditEndpoint,
      agentType,
      publicKeyPem,
      created: now,
      updated: now,
    }),
  };

  store.dids[did] = record;
  saveStore(store);
  return record;
}

/**
 * Refuse to construct a DID without an explicit value. The AIP module
 * is product-neutral; identity-bearing defaults are the caller's
 * responsibility. A missing required option throws AIP_ERR_006.
 */
function requireOption(name, value) {
  if (value === undefined || value === null || value === '') {
    const err = new Error(
      `getOrCreateAgentDID: required option "${name}" not provided. ` +
      `The AIP module does not supply identity defaults; pass an explicit ` +
      `value (typically via the DIDProvider registered with setDIDProvider).`
    );
    err.code = 'AIP_ERR_006';
    throw err;
  }
  return value;
}

/**
 * Validate the owner block. The AIP module never reads environment
 * variables for identity; the owner must be supplied explicitly by the
 * caller (typically via the DIDProvider).
 *
 * @param {object|undefined} explicit
 * @returns {{name: string, org: string, contactProof: string}}
 */
function requireOwner(explicit) {
  if (!explicit || typeof explicit !== 'object') {
    return requireOption('owner', null);
  }
  if (!explicit.name || !explicit.org) {
    const err = new Error(
      'getOrCreateAgentDID: options.owner must include {name, org, contactProof}. ' +
      'The AIP module does not read host-prefixed env vars; supply the principal explicitly ' +
      '(typically via the DIDProvider registered with setDIDProvider).'
    );
    err.code = 'AIP_ERR_006';
    throw err;
  }
  return {
    name: explicit.name,
    org: explicit.org,
    contactProof: explicit.contactProof || '',
  };
}

/**
 * Construct a fresh AgentDIDDocument per AIP §5.2 schema.
 *
 * @private
 */
function buildDocument({
  did, controller, owner, auditEndpoint, agentType, publicKeyPem, created, updated,
}) {
  return {
    did,
    version: AIP_VERSION,
    controller,
    owner,
    publicKey: [
      {
        id: `${did}#key-1`,
        type: KEY_TYPE_ED25519,
        publicKeyMultibase: publicKeyToMultibase(publicKeyPem),
      },
    ],
    capabilityVector: capabilitiesFor(agentType.toUpperCase()) ||
                      capabilitiesFor('RESEARCHER'),
    delegationScope: {
      allowedDelegators: [controller],
      maxDelegationDepth: MAX_DELEGATION_DEPTH_DEFAULT,
    },
    auditEndpoint,
    created,
    updated,
  };
}

/**
 * Re-export an agent's DID document (for an external registry fetch).
 *
 * @param {string} agentType
 * @returns {AgentDIDDocument}
 */
export function getAgentDIDDocument(agentType) {
  const record = getOrCreateAgentDID(agentType);
  return record.document;
}

/**
 * Sign a payload with the agent's Ed25519 private key. Returns a base64url string.
 *
 * @param {string} agentType
 * @param {Buffer|Uint8Array|string} payloadBytes - Bytes to sign (canonical JSON)
 * @returns {string} base64url-encoded signature
 */
export function sign(agentType, payloadBytes) {
  const record = getOrCreateAgentDID(agentType);
  const keyObj = createPrivateKey(record.privateKeyPem);
  const buf = Buffer.isBuffer(payloadBytes) || payloadBytes instanceof Uint8Array
    ? Buffer.from(payloadBytes)
    : Buffer.from(payloadBytes, 'utf8');
  const sig = edSign(null, buf, keyObj);
  return sig.toString('base64url');
}

/**
 * Verify an Ed25519 signature against an agent's public key.
 *
 * @param {string} agentType
 * @param {string} signatureB64Url
 * @param {Buffer|Uint8Array|string} payloadBytes
 * @returns {boolean}
 */
export function verify(agentType, signatureB64Url, payloadBytes) {
  const record = getOrCreateAgentDID(agentType);
  const keyObj = createPublicKey(record.publicKeyPem);
  const buf = Buffer.isBuffer(payloadBytes) || payloadBytes instanceof Uint8Array
    ? Buffer.from(payloadBytes)
    : Buffer.from(payloadBytes, 'utf8');
  const sig = Buffer.from(signatureB64Url, 'base64url');
  return edVerify(null, buf, keyObj, sig);
}

/**
 * Begin key rotation for an agent. Per AIP §5.5, the old key has a 24-hour grace
 * period before being considered revoked (revokedAt is set; verifier must then
 * check and reject keys past their grace window).
 *
 * @param {string} agentType
 * @returns {AgentDIDRecord} The new record (with rotated key)
 */
export function rotateKey(agentType) {
  const store = loadStore();
  const existing = Object.values(store.dids).find(d => d.agentType === agentType);
  if (!existing) throw new Error(`No AgentDID exists for ${agentType}; call getOrCreate first`);

  // Mark existing as revoked (with grace period)
  existing.revokedAt = new Date().toISOString();

  // Generate new key + document
  const { privateKeyPem, publicKeyPem } = generateEd25519KeyPair();
  const now = new Date().toISOString();
  const newRecord = {
    did: existing.did,                  // DID itself never changes (§5.5)
    agentType,
    privateKeyPem,
    publicKeyPem,
    created: existing.created,
    updated: now,
    revokedAt: null,
    document: buildDocument({
      did: existing.did,
      controller: existing.document.controller,
      owner: existing.document.owner,
      auditEndpoint: existing.document.auditEndpoint,
      agentType,
      publicKeyPem,
      created: existing.created,
      updated: now,
    }),
  };

  store.dids[newRecord.did] = newRecord;
  saveStore(store);
  return newRecord;
}

// Default export for ergonomic import
export default {
  getOrCreateAgentDID,
  getAgentDIDDocument,
  sign,
  verify,
  rotateKey,
};
