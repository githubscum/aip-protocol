// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file messageEnvelope.js
 * @description AIP v1.0 §6 MessageEnvelope — base type for all AIP messages.
 * Constructs envelopes with Ed25519 signature over RFC 8785 canonical JSON.
 * Verifies signatures + timestamp bounds (AIP §9.4 replay window) +
 * duplicate messageId rejection (AIP_ERR_012).
 *
 * Every envelope that crosses a stage or process boundary MUST be
 * constructed via createMessageEnvelope and verified via verifyMessageEnvelope.
 *
 * @module aip/messageEnvelope
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import { randomUUID } from 'crypto';
import { canonicalize } from './canonicalJson.js';
import {
  AIP_VERSION,
  MESSAGE_TYPES,
  REJECT_PAST_MS,
  REJECT_FUTURE_MS,
} from './constants.js';
import { getDIDProvider } from './didProvider.js';

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §6.1)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} MessageSender
 * @property {string} did
 * @property {string} keyId
 */

/**
 * @typedef {Object} MessageRecipient
 * @property {string} did
 */

/**
 * @typedef {Object} MessageEnvelope
 * @property {string}           aipVersion
 * @property {string}           messageId
 * @property {string}           sessionId
 * @property {string}           timestamp       ISO 8601 with milliseconds
 * @property {MessageSender}    sender
 * @property {MessageRecipient} recipient
 * @property {string}           messageType     HELLO|CAPABILITY|ACCEPT|REJECT|TASK|RESULT|ERROR|CLOSE
 * @property {string}           signature       base64url Ed25519 sig over canonical envelope
 * @property {object}           body            Type-specific payload
 */

/**
 * @typedef {Object} CreateEnvelopeParams
 * @property {string}      fromAgentType    Local agent name (e.g. 'builder')
 * @property {string}      toDid            Recipient DID
 * @property {string}      messageType      One of MESSAGE_TYPES
 * @property {string}      sessionId
 * @property {object}      body             Type-specific body
 * @property {string}      [keyId]          Optional explicit key ID (defaults to key-1)
 */

// ──────────────────────────────────────────────────────────────────────────
// IN-MEMORY DUPLICATE-MESSAGE-ID CACHE (AIP §9.4)
// Per-session messageId cache for the duration of the session.
// ──────────────────────────────────────────────────────────────────────────
const _seenMessageIds = new Map(); // sessionId → Set<messageId>

function markMessageIdSeen(sessionId, messageId) {
  let set = _seenMessageIds.get(sessionId);
  if (!set) {
    set = new Set();
    _seenMessageIds.set(sessionId, set);
  }
  if (set.has(messageId)) return false;
  set.add(messageId);
  return true;
}

/** Forget a session (for cleanup after CLOSE). */
export function clearMessageIdCache(sessionId) {
  _seenMessageIds.delete(sessionId);
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: createMessageEnvelope
// ──────────────────────────────────────────────────────────────────────────

/**
 * Construct and sign an AIP-conformant MessageEnvelope.
 * Signature is computed over the canonical JSON of the envelope EXCLUDING the
 * signature field itself (AIP §9.3).
 *
 * @param {CreateEnvelopeParams} params
 * @returns {MessageEnvelope}
 */
export function createMessageEnvelope(params) {
  if (!params || !params.fromAgentType)  throw new Error('createMessageEnvelope: fromAgentType required');
  if (!params.toDid)                       throw new Error('createMessageEnvelope: toDid required');
  if (!MESSAGE_TYPES[params.messageType] && params.messageType !== MESSAGE_TYPES.HANDSHAKE_OFFER) {
    throw new Error(`createMessageEnvelope: invalid messageType ${params.messageType}`);
  }
  if (!params.sessionId)                   throw new Error('createMessageEnvelope: sessionId required');
  if (params.body === undefined)           throw new Error('createMessageEnvelope: body required');

  const provider = getDIDProvider();
  const record = provider.getDID(params.fromAgentType);
  const keyId = params.keyId || `${record.did}#key-1`;

  const envelopeUnsigned = {
    aipVersion: AIP_VERSION,
    messageId:  randomUUID(),
    sessionId:  params.sessionId,
    timestamp:  new Date().toISOString(),
    sender: {
      did:   record.did,
      keyId,
    },
    recipient: {
      did: params.toDid,
    },
    messageType: params.messageType,
    body: params.body,
  };

  // Sign canonical JSON of unsigned envelope
  const canonical = canonicalize(envelopeUnsigned);
  const signature = provider.sign(params.fromAgentType, canonical);

  return {
    ...envelopeUnsigned,
    signature,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: verifyMessageEnvelope
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} VerifyResult
 * @property {boolean} valid
 * @property {string}  [reason]
 * @property {string}  [errorCode]  AIP_ERR_xxx
 */

/**
 * Verify a MessageEnvelope: signature, timestamp bounds, and duplicate detection.
 * Resolves the sender's DID via getOrCreateAgentDID to obtain the public key
 * (in v0.1, the registry is local; v0.2 will resolve remote DIDs).
 *
 * @param {MessageEnvelope} envelope
 * @param {string} fromAgentType - The local agent type whose key should verify the sig
 *                                  (in v0.1, the sender DID maps 1:1 to a local agent)
 * @returns {VerifyResult}
 */
export function verifyMessageEnvelope(envelope, fromAgentType) {
  if (!envelope || typeof envelope !== 'object') {
    return { valid: false, reason: 'Envelope missing or malformed', errorCode: 'AIP_ERR_006' };
  }
  if (envelope.aipVersion !== AIP_VERSION) {
    return { valid: false, reason: `Unsupported AIP version: ${envelope.aipVersion}`, errorCode: 'AIP_ERR_020' };
  }

  // Timestamp bounds (§9.4)
  const ts = Date.parse(envelope.timestamp);
  if (Number.isNaN(ts)) {
    return { valid: false, reason: 'Invalid timestamp', errorCode: 'AIP_ERR_006' };
  }
  const now = Date.now();
  if (now - ts > REJECT_PAST_MS) {
    return { valid: false, reason: 'Timestamp too far in the past', errorCode: 'AIP_ERR_013' };
  }
  if (ts - now > REJECT_FUTURE_MS) {
    return { valid: false, reason: 'Timestamp too far in the future', errorCode: 'AIP_ERR_013' };
  }

  // Duplicate messageId (§9.4)
  if (!markMessageIdSeen(envelope.sessionId, envelope.messageId)) {
    return { valid: false, reason: 'Duplicate messageId', errorCode: 'AIP_ERR_012' };
  }

  // Signature verification
  const { signature, ...unsigned } = envelope;
  const canonical = canonicalize(unsigned);
  const ok = getDIDProvider().verify(fromAgentType, signature, canonical);
  if (!ok) {
    return { valid: false, reason: 'Signature invalid', errorCode: 'AIP_ERR_005' };
  }

  return { valid: true };
}

// Default export
export default {
  createMessageEnvelope,
  verifyMessageEnvelope,
  clearMessageIdCache,
};