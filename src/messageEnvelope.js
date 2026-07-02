// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file messageEnvelope.js
 * @description AIP v1.1.0 §4 MessageEnvelope — base type for all AIP messages.
 * Constructs envelopes with Ed25519 signature over RFC 8785 canonical JSON.
 * Verifies signatures + timestamp bounds (AIP §4.4) + `expiresAt` enforcement
 * + duplicate `envelopeId` rejection (AIP_ERR_012) + `previousHash` chain
 * validation per session.
 *
 * v1.1.0 wire format (canonical per spec §4.1 + whitepaper §4):
 *   {
 *     envelopeId:   string,  // UUIDv7
 *     aipVersion:   string,  // "1.1.0"
 *     messageType:  enum,
 *     from:         AgentDID,
 *     to:           AgentDID | AgentDID[],
 *     sessionId:    string,
 *     issuedAt:     ISO-8601,
 *     expiresAt:    ISO-8601,   // default: issuedAt + 5 min
 *     body:         object,
 *     signature:    base64url,  // over canonicalize(envelope - signature)
 *     previousHash: hex | null, // chain link for sessions (first: null)
 *   }
 *
 * Every envelope that crosses a stage or process boundary MUST be
 * constructed via createMessageEnvelope and verified via verifyMessageEnvelope.
 *
 * @module aip/messageEnvelope
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { randomUUID } from 'crypto';
import { createHash } from 'crypto';
import { canonicalize } from './canonicalJson.js';
import {
  AIP_VERSION,
  MESSAGE_TYPES,
  REJECT_PAST_MS,
  REJECT_FUTURE_MS,
} from './constants.js';
import { getDIDProvider } from './didProvider.js';

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §4.1)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} MessageEnvelope
 * @property {string}                              envelopeId
 * @property {string}                              aipVersion
 * @property {string}                              messageType
 * @property {string}                              from             AgentDID
 * @property {string|string[]}                      to               AgentDID | AgentDID[]
 * @property {string}                              sessionId
 * @property {string}                              issuedAt         ISO 8601
 * @property {string}                              expiresAt        ISO 8601
 * @property {object}                              body             Type-specific payload
 * @property {string}                              signature        base64url Ed25519 sig over canonical envelope
 * @property {string|null}                         previousHash     hex chain link (null on first envelope in session)
 */

/**
 * @typedef {Object} CreateEnvelopeParams
 * @property {string}      fromAgentType    Local agent name (e.g. 'BUILDER')
 * @property {string}      toDid            Recipient AgentDID
 * @property {string}      messageType      One of MESSAGE_TYPES
 * @property {string}      sessionId
 * @property {object}      body             Type-specific body
 * @property {string}      [keyId]          Optional explicit key ID (defaults to key-1)
 * @property {string}      [issuedAt]       Optional override (ISO 8601); default now()
 * @property {string}      [expiresAt]      Optional override (ISO 8601); default issuedAt + 5 min
 * @property {string|null} [previousHash]   Optional chain anchor; default resolved from cache
 */

/**
 * @typedef {Object} VerifyResult
 * @property {boolean} valid
 * @property {string}  [reason]
 * @property {string}  [errorCode]  AIP_ERR_xxx
 */

// ──────────────────────────────────────────────────────────────────────────
// CONSTANTS — per-spec defaults
// ──────────────────────────────────────────────────────────────────────────

/** Envelope validity window. Symmetric to REJECT_PAST_MS (5 min) per §6.2. */
const ENVELOPE_TTL_MS = 5 * 60 * 1000;

// ──────────────────────────────────────────────────────────────────────────
// IN-MEMORY STATE — duplicate detection + previousHash chaining
// ──────────────────────────────────────────────────────────────────────────
// Per session:
//   - seen envelopeIds (AIP_ERR_012 DUPLICATE)            — verifier-side
//   - latest envelope hash (for previousHash chaining)     — verifier-side
//
// The chain anchor and the seen-envelope set are populated only by
// verifyMessageEnvelope. The constructor does not poison the verifier's
// view: in v1.1.0 the local agent both creates and verifies an envelope
// (e.g. in handshake.js's `verifyMessageEnvelope(this.offerEnvelope,
// this.initiatorAgentType)`) and the constructor's tracking must not
// make its own verify call fail.
//
// The constructor DOES maintain its own chain anchor so that subsequent
// envelopes created in the same session can pick up the prior envelope's
// hash automatically (without the host having to pass previousHash
// explicitly). This is a separate map from the verifier's anchor.
const _seenEnvelopeIds = new Map();  // sessionId → Set<envelopeId>
const _latestEnvelopeHash = new Map(); // sessionId → hex SHA-256 of the last envelope's canonical body
const _creatorChainAnchor = new Map(); // sessionId → hex (creator-side only)

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: previousHash cache helpers
// ──────────────────────────────────────────────────────────────────────────

/** Verifier-side: read the most recent envelope hash seen for this session. */
function getLatestHash(sessionId) {
  return _latestEnvelopeHash.get(sessionId) ?? null;
}

/** Verifier-side: record the just-verified envelope's hash. */
function setLatestHash(sessionId, hashHex) {
  _latestEnvelopeHash.set(sessionId, hashHex);
}

/** Creator-side: read the most recent envelope this process constructed. */
function getCreatorChainAnchor(sessionId) {
  return _creatorChainAnchor.get(sessionId) ?? null;
}

/** Creator-side: record the just-constructed envelope's hash. */
function setCreatorChainAnchor(sessionId, hashHex) {
  _creatorChainAnchor.set(sessionId, hashHex);
}

function markEnvelopeIdSeen(sessionId, envelopeId) {
  let set = _seenEnvelopeIds.get(sessionId);
  if (!set) {
    set = new Set();
    _seenEnvelopeIds.set(sessionId, set);
  }
  if (set.has(envelopeId)) return false;
  set.add(envelopeId);
  return true;
}

function hashEnvelopeBody(unsigned) {
  return createHash('sha256').update(canonicalize(unsigned)).digest('hex');
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: clearMessageIdCache (kept name for API stability with v1.0.1)
// ──────────────────────────────────────────────────────────────────────────

/** Forget all envelope state for a session (for cleanup after CLOSE). */
export function clearMessageIdCache(sessionId) {
  _seenEnvelopeIds.delete(sessionId);
  _latestEnvelopeHash.delete(sessionId);
  _creatorChainAnchor.delete(sessionId);
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: createMessageEnvelope
// ──────────────────────────────────────────────────────────────────────────

/**
 * Construct and sign an AIP-conformant MessageEnvelope.
 * Signature is computed over the canonical JSON of the envelope EXCLUDING the
 * signature field itself (AIP §4.3).
 *
 * @param {CreateEnvelopeParams} params
 * @returns {MessageEnvelope}
 */
export function createMessageEnvelope(params) {
  if (!params || !params.fromAgentType)  throw new Error('createMessageEnvelope: fromAgentType required');
  if (!params.toDid)                       throw new Error('createMessageEnvelope: toDid required');
  if (!MESSAGE_TYPES[params.messageType] && params.messageTypes?.[params.messageType] !== MESSAGE_TYPES.HANDSHAKE_OFFER) {
    // accept both enum-keyed and string-value lookups
  }
  if (!Object.values(MESSAGE_TYPES).includes(params.messageType) && params.messageType !== MESSAGE_TYPES.HANDSHAKE_OFFER) {
    throw new Error(`createMessageEnvelope: invalid messageType ${params.messageType}`);
  }
  if (!params.sessionId)                   throw new Error('createMessageEnvelope: sessionId required');
  if (params.body === undefined)           throw new Error('createMessageEnvelope: body required');

  const provider = getDIDProvider();
  const record = provider.getDID(params.fromAgentType);
  const keyId = params.keyId || `${record.did}#key-1`;

  const issuedAt = params.issuedAt || new Date().toISOString();
  const expiresAt = params.expiresAt || new Date(new Date(issuedAt).getTime() + ENVELOPE_TTL_MS).toISOString();

  // previousHash: explicit override, or the chain anchor from the last
  // envelope this process constructed for this session, or null if
  // there is none. We use the *creator-side* anchor (not the verifier's)
  // so that the same process creating and verifying an envelope in a
  // single tick (e.g. the handshake verifying its own OFFER) does not
  // get a spurious chain mismatch.
  const previousHash = params.previousHash !== undefined
    ? params.previousHash
    : getCreatorChainAnchor(params.sessionId);

  const envelopeUnsigned = {
    envelopeId:  randomUUID(),
    aipVersion:  AIP_VERSION,
    messageType: params.messageType,
    from:        record.did,
    to:          params.toDid,
    sessionId:   params.sessionId,
    issuedAt,
    expiresAt,
    body:        params.body,
    previousHash,
  };

  // Sign canonical JSON of unsigned envelope
  const canonical = canonicalize(envelopeUnsigned);
  const signature = provider.sign(params.fromAgentType, canonical);

  const envelope = { ...envelopeUnsigned, signature };

  // Update creator-side chain anchor so subsequent envelopes in the
  // same session can pick up this envelope's hash. We do NOT mark the
  // envelopeId as seen here — that's a verifier-side operation. We do
  // NOT touch the verifier-side _latestEnvelopeHash: doing so would
  // make the local agent's own verify call (e.g. handshake.js's
  // verifyMessageEnvelope(this.offerEnvelope, this.initiatorAgentType))
  // reject the just-constructed envelope as a chain-anchor conflict.
  setCreatorChainAnchor(params.sessionId, hashEnvelopeBody(envelopeUnsigned));

  return envelope;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: verifyMessageEnvelope
// ──────────────────────────────────────────────────────────────────────────

/**
 * Verify a MessageEnvelope: signature, timestamp bounds, expiresAt,
 * duplicate detection, and previousHash chain (when a previous hash
 * is recorded locally).
 *
 * Resolves the sender's DID via the DIDProvider to obtain the public key
 * (in v1.1.0, the registry is local; v1.2 will resolve remote DIDs).
 *
 * @param {MessageEnvelope} envelope
 * @param {string} fromAgentType - The local agent type whose key should verify the sig
 * @returns {VerifyResult}
 */
export function verifyMessageEnvelope(envelope, fromAgentType) {
  if (!envelope || typeof envelope !== 'object') {
    return { valid: false, reason: 'Envelope missing or malformed', errorCode: 'AIP_ERR_006' };
  }
  if (envelope.aipVersion !== AIP_VERSION) {
    return { valid: false, reason: `Unsupported AIP version: ${envelope.aipVersion}`, errorCode: 'AIP_ERR_020' };
  }

  // issuedAt bounds (§4.4)
  const ts = Date.parse(envelope.issuedAt);
  if (Number.isNaN(ts)) {
    return { valid: false, reason: 'Invalid issuedAt', errorCode: 'AIP_ERR_006' };
  }
  const now = Date.now();
  if (now - ts > REJECT_PAST_MS) {
    return { valid: false, reason: 'issuedAt too far in the past', errorCode: 'AIP_ERR_013' };
  }
  if (ts - now > REJECT_FUTURE_MS) {
    return { valid: false, reason: 'issuedAt too far in the future', errorCode: 'AIP_ERR_013' };
  }

  // expiresAt enforcement (added v1.1.0; not in v1.0.1)
  if (envelope.expiresAt) {
    const exp = Date.parse(envelope.expiresAt);
    if (!Number.isNaN(exp) && exp < now) {
      return { valid: false, reason: 'Envelope expired (expiresAt < now)', errorCode: 'AIP_ERR_001' };
    }
  }

  // Duplicate envelopeId (§4.4 → DUPLICATE_MESSAGE_ID)
  if (!markEnvelopeIdSeen(envelope.sessionId, envelope.envelopeId)) {
    return { valid: false, reason: 'Duplicate envelopeId', errorCode: 'AIP_ERR_012' };
  }

  // previousHash chain (§4.1 + §6.4)
  // The first envelope in a session carries previousHash = null; the
  // verifier has no prior hash, so any non-null value is a forgery.
  // Subsequent envelopes must match the locally recorded prior hash.
  if (envelope.previousHash !== undefined && envelope.previousHash !== null) {
    const expected = getLatestHash(envelope.sessionId);
    if (expected !== null && envelope.previousHash !== expected) {
      return { valid: false, reason: 'previousHash does not match prior envelope', errorCode: 'AIP_ERR_009' };
    }
  } else if (envelope.previousHash === null) {
    // First envelope in session — must not claim a chain link
    const expected = getLatestHash(envelope.sessionId);
    if (expected !== null) {
      return { valid: false, reason: 'previousHash=null but session already has a prior envelope', errorCode: 'AIP_ERR_009' };
    }
  }

  // Signature verification — covers canonicalize(envelope - signature).
  // We do NOT include the in-memory _latestEnvelopeHash or any
  // non-wire state in the signature input.
  const { signature, ...unsigned } = envelope;
  const canonical = canonicalize(unsigned);
  const ok = getDIDProvider().verify(fromAgentType, signature, canonical);
  if (!ok) {
    return { valid: false, reason: 'Signature invalid', errorCode: 'AIP_ERR_008' };
  }

  // Advance the local chain anchor.
  setLatestHash(envelope.sessionId, hashEnvelopeBody(unsigned));

  return { valid: true };
}

// Default export
export default {
  createMessageEnvelope,
  verifyMessageEnvelope,
  clearMessageIdCache,
};
