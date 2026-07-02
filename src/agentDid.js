// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file agentDid.js
 * @description AIP v1.1.0 §5 Identity Model: AgentDID generation, persistence,
 * and Ed25519 signing. Conforms to W3C DID v1.0 specification with the
 * AIP-specific method: did:aip:<agent-type-code>:<base32>.
 *
 * v1.1.0 wire shape (canonical per whitepaper §2.1 + spec §5.1):
 *
 *   DID syntax:
 *     did:aip:<AGENT_TYPE>:<base32(random-128bit)>
 *
 *   DID document:
 *     {
 *       id:                 "did:aip:...",
 *       verificationMethod: [{ id, type, publicKeyMultibase }],
 *       capabilityVector:   ["research.deep", ...],
 *       created:            ISO-8601,
 *       updated:            ISO-8601,
 *     }
 *
 * v1.1.0 drops the v1.0.1 fields that were not in the whitepaper
 * (version, owner, controller, delegationScope.allowedDelegators,
 * auditEndpoint). maxDelegationDepth stays per spec §7.4.
 *
 * Per AIP §3.4 Sovereign Identity, key rotation is permitted but the DID
 * never changes. Per §14.2, rotation grace period is 30 days.
 *
 * @module aip/agentDid
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import {
  generateKeyPairSync,
  sign as edSign,
  verify as edVerify,
  createPrivateKey,
  createPublicKey,
} from 'crypto';
import { randomBytes, randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  AIP_VERSION,
  KEY_TYPE_ED25519,
  AGENT_CAPABILITIES,
  AGENT_TYPE_REGISTRY,
  capabilitiesFor,
  isRegisteredAgentType,
  MAX_DELEGATION_DEPTH_DEFAULT,
} from './constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Package-internal default path; hosts can override via AIP_DIDS_PATH.
const DEFAULT_STORE  = path.join(__dirname, '..', 'aip_dids.json');
const DID_STORE_PATH = process.env.AIP_DIDS_PATH || DEFAULT_STORE;

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §5.1 / §5.2 schema-faithful, v1.1.0)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} AgentDIDDocument
 * @property {string}   id
 * @property {Array<{id: string, type: string, publicKeyMultibase: string}>} verificationMethod
 * @property {string[]} capabilityVector
 * @property {string}   created       ISO 8601
 * @property {string}   updated       ISO 8601
 * @property {number}   maxDelegationDepth   Per spec §7.4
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
 * @property {string|null} revokedAt    Set when key rotation begins; grace period 30d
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
// INTERNAL: base32 (Crockford) — for the canonical DID's <random-id>
// per whitepaper §2.1 ("lowercase Crockford Base32").
// ──────────────────────────────────────────────────────────────────────────

const B32_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'; // Crockford (lowercase, no i/l/o/u)

/**
 * Encode a Buffer as lowercase Crockford Base32. Per whitepaper §2.1 the
 * random-id is a 128-bit value drawn from a CSPRNG and encoded in
 * lowercase Crockford Base32. The Crockford alphabet omits i, l, o, u
 * to avoid visual ambiguity.
 */
function base32Encode(buf) {
  // Convert bytes to a BigInt
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  // Count leading zero bytes — each becomes a leading '0'
  let leadingZeros = 0;
  for (const b of buf) {
    if (b === 0) leadingZeros++;
    else break;
  }
  // Encode
  let result = '';
  while (n > 0n) {
    const r = Number(n & 0x1Fn); // 0x1F = 31
    result = B32_ALPHABET[r] + result;
    n >>= 5n;
  }
  for (let i = 0; i < leadingZeros; i++) result = '0' + result;
  return result;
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
 */
function publicKeyToMultibase(publicKeyPem) {
  const keyObj = createPublicKey(publicKeyPem);
  const spki = keyObj.export({ type: 'spki', format: 'der' });
  // DER prefix for Ed25519 is 12 bytes; remaining 32 bytes are the raw key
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
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  let leadingZeros = 0;
  for (const b of buf) {
    if (b === 0) leadingZeros++;
    else break;
  }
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
 * v1.1.0: the agentType is the canonical AGENT_TYPE_REGISTRY code
 * (e.g. 'RESEARCHER', 'BUILDER'). The DID has the form
 * `did:aip:<AGENT_TYPE>:<base32>`.
 *
 * The AIP module is product-neutral: it does NOT hardcode any
 * controller, owner, or audit endpoint. The DID document contains
 * only the fields mandated by spec §5.2 + whitepaper §2.2.
 *
 * @param {string} agentType - Canonical agent-type code from AGENT_TYPE_REGISTRY
 * @returns {AgentDIDRecord}
 * @throws {Error} if the agentType is not in the canonical registry
 */
export function getOrCreateAgentDID(agentType) {
  if (!agentType || typeof agentType !== 'string') {
    throw new Error('agentType is required');
  }
  const normalized = agentType.toUpperCase();
  if (!isRegisteredAgentType(normalized)) {
    const err = new Error(
      `getOrCreateAgentDID: agentType "${agentType}" is not in the canonical registry. ` +
      `Valid codes: ${AGENT_TYPE_REGISTRY.join(', ')}.`
    );
    err.code = 'AIP_ERR_006';
    throw err;
  }

  const store = loadStore();
  const existing = Object.values(store.dids).find(d => d.agentType === normalized);
  if (existing) return existing;

  // Generate new DID with the canonical format
  const randomId = base32Encode(randomBytes(16));  // 128-bit random
  const did = `did:aip:${normalized}:${randomId}`;

  const { privateKeyPem, publicKeyPem } = generateEd25519KeyPair();
  const now = new Date().toISOString();

  const record = {
    did,
    agentType: normalized,
    privateKeyPem,
    publicKeyPem,
    created: now,
    updated: now,
    revokedAt: null,
    document: buildDocument({
      did,
      agentType: normalized,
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
 * Construct a fresh AgentDIDDocument per AIP §5.2 schema.
 *
 * v1.1.0: only the canonical fields per whitepaper §2.2.
 *
 * @private
 */
function buildDocument({
  did, agentType, publicKeyPem, created, updated,
}) {
  return {
    id: did,
    verificationMethod: [
      {
        id: `${did}#key-1`,
        type: KEY_TYPE_ED25519,
        publicKeyMultibase: publicKeyToMultibase(publicKeyPem),
      },
    ],
    capabilityVector: capabilitiesFor(agentType),
    created,
    updated,
    maxDelegationDepth: MAX_DELEGATION_DEPTH_DEFAULT,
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
 * Begin key rotation for an agent. Per AIP §14.2, the old key has a
 * 30-day grace period before being considered revoked (revokedAt is
 * set; verifier must then check and reject keys past their grace
 * window).
 *
 * @param {string} agentType
 * @returns {AgentDIDRecord} The new record (with rotated key)
 */
export function rotateKey(agentType) {
  const store = loadStore();
  const existing = Object.values(store.dids).find(d => d.agentType === agentType.toUpperCase());
  if (!existing) throw new Error(`No AgentDID exists for ${agentType}; call getOrCreate first`);

  // Mark existing as revoked (with grace period)
  existing.revokedAt = new Date().toISOString();

  // Generate new key + document
  const { privateKeyPem, publicKeyPem } = generateEd25519KeyPair();
  const now = new Date().toISOString();
  const newRecord = {
    did: existing.did,                  // DID itself never changes (§5.5)
    agentType: existing.agentType,
    privateKeyPem,
    publicKeyPem,
    created: existing.created,
    updated: now,
    revokedAt: null,
    document: buildDocument({
      did: existing.did,
      agentType: existing.agentType,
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
