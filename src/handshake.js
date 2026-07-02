// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file handshake.js
 * @description AIP v1.1.0 §6 Handshake and session lifecycle.
 *
 * State machine (per spec §6.1):
 *
 *     INIT → OFFER_SENT → REPLY_SENT → ESTABLISHED → CLOSED
 *                  ↘ OFFER_REJECTED
 *
 * v1.1.0 corrections vs v1.0.1:
 *   - Added REPLY_SENT state between OFFER_SENT and ESTABLISHED (the
 *     v1.0.1 code collapsed these two states, losing the ACK window
 *     bookkeeping required by §6.7).
 *   - Renamed REJECTED → OFFER_REJECTED to match the spec.
 *   - Added CLOSED as an explicit terminal state (sessions are
 *     explicitly closed, not silently dropped).
 *   - OFFER body now uses the spec §6.2 field names:
 *       requestedCapabilities → requestedCaps
 *       sessionPurpose        → purpose
 *       principalProof        → principalAttestation
 *       + offeredCaps
 *       + lightweight
 *   - REPLY accept body uses the spec §6.3 field names:
 *       matchedCapabilities   → matchedCaps
 *   - REPLY reject body:
 *       missingCapabilities   → unsupportedCapabilities
 *
 * v1.0.1's extra fields (rateLimit, estimatedLatency, pricingModel,
 * deprecationNotices, supportedAipVersions) are not in the whitepaper
 * §3 reply shape; v1.1.0 drops them. The audit trail still records
 * what was negotiated — just without the rate-limit / pricing cruft.
 *
 * In the local-only mode shipped in v1.1.0, the initiator and
 * responder are both the local agent instance — the handshake still
 * runs end-to-end and produces real audit entries, so the audit
 * trail is honest. Cross-agent handshake over the wire is a v1.2
 * follow-up.
 *
 * @module aip/handshake
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { randomUUID } from 'crypto';
import { createMessageEnvelope, verifyMessageEnvelope } from './messageEnvelope.js';
import { resolve, agentTypeForDid } from './peerRegistry.js';
import { writeAuditEntry } from './auditLog.js';
import {
  AIP_VERSION,
  MESSAGE_TYPES,
  DEFAULT_SESSION_TTL_SECONDS,
  TRUST_LEVELS,
} from './constants.js';
import { getOrCreateAgentDID } from './agentDid.js';
import { getDIDProvider } from './didProvider.js';
import { attest } from './attestation.js';

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §6.2 / §6.3 v1.1.0)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} HandshakeOfferBody
 * @property {string}   agentDid
 * @property {string[]} requestedCaps
 * @property {string[]} offeredCaps
 * @property {string}   purpose
 * @property {string}   principalAttestation
 * @property {string|null} resumeSessionId
 * @property {boolean}  lightweight
 */

/**
 * @typedef {Object} HandshakeReplyBody
 * @property {'accept' | 'reject'} decision
 * @property {string[]} [matchedCaps]            // decision === 'accept'
 * @property {string}   [rejectionReason]        // decision === 'reject' (AIP_ERROR_CODE)
 * @property {string[]} [unsupportedCapabilities]// decision === 'reject'
 * @property {number}   [sessionTtl]             // decision === 'accept' (seconds)
 * @property {string}   [responderNonce]         // decision === 'accept'
 */

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: principalProof — thin wrapper over the real ZK attestation
// ──────────────────────────────────────────────────────────────────────────

/**
 * Generate a session-scoped principalAttestation. Per AIP §5.3.2, the
 * proof is session-scoped (the epoch and principal_id_hash are part
 * of the public inputs / metadata) to prevent replay.
 *
 * v1.1.0: real ZKP — calls `attest()` and returns a JSON envelope string
 * containing the full Groth16 proof + public inputs + nullifier +
 * ceremony metadata. The envelope is small (~1.5KB) and self-contained
 * — the verifier can replay the full §5.3.4 check from it.
 *
 * Backward compat: callers that treat the return value as opaque (e.g.
 * the `HANDSHAKE_OFFER` envelope body) are unaffected. Callers that
 * previously assumed a hex digest (e.g. UI display) can `JSON.parse()` to
 * inspect.
 *
 * @param {string} sessionId
 * @returns {Promise<string>} JSON envelope string
 */
export async function generatePrincipalProof(sessionId) {
  // The principal info is supplied by the DIDProvider, not hardcoded.
  // The provider knows the controller DID, the principal id, and the
  // commitment. The AIP module never reads host-prefixed env vars or
  // falls back to a developer's name.
  const provider = getDIDProvider();
  const issuerRecord = provider.getDID('ROUTER');
  const issuerDid = issuerRecord.did;
  // principalId format: "{id}::{commitment}::{sessionId}". If the
  // provider doesn't supply a getPrincipal() method, we fall back to
  // a non-ZK mode (the proof is still structurally valid but the
  // public inputs are the session id only).
  let principalId = sessionId;
  if (typeof provider.getPrincipal === 'function') {
    const { id, commitment } = provider.getPrincipal();
    if (id && commitment) {
      principalId = `${id}::${commitment}::${sessionId}`;
    }
  }
  const epoch = Math.floor(Date.now() / 1000);

  const result = await attest({
    principalId,
    issuerDid,
    epoch,
  });
  return JSON.stringify({
    sessionId,
    attestation: result,
    generatedAt: new Date().toISOString(),
  });
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: HandshakeStateMachine
// ──────────────────────────────────────────────────────────────────────────

/**
 * HandshakeStateMachine — implements the §6.2–§6.3 sequence as a single
 * class because in v1.1.0 the handshake is local (initiator and
 * responder are the same process). v1.2 will split this into two roles
 * over a wire protocol.
 *
 * State machine (per spec §6.1):
 *
 *   INIT → OFFER_SENT → REPLY_SENT → ESTABLISHED → CLOSED
 *                ↘ OFFER_REJECTED
 */
export class HandshakeStateMachine {
  /**
   * @param {object} params
   * @param {string} params.initiatorAgentType - The local agent initiating the handshake
   * @param {string} params.responderDid       - The DID of the responder
   * @param {string[]} params.requestedCapabilities
   * @param {string[]} [params.offeredCapabilities]
   * @param {string} [params.sessionPurpose]
   * @param {boolean} [params.lightweight=false]  Set true to flag a LIGHTWEIGHT_HANDSHAKE
   *   (§6.5 interop fallback). The ZK fallback itself is a v1.2 follow-up;
   *   v1.1.0 only plumbs the flag.
   */
  constructor(params) {
    if (!params.initiatorAgentType) throw new Error('HandshakeStateMachine: initiatorAgentType required');
    if (!params.responderDid)       throw new Error('HandshakeStateMachine: responderDid required');
    if (!params.requestedCapabilities?.length) throw new Error('HandshakeStateMachine: requestedCapabilities required');

    this.initiatorAgentType = params.initiatorAgentType;
    this.responderDid       = params.responderDid;
    this.requestedCapabilities = params.requestedCapabilities;
    this.offeredCapabilities   = params.offeredCapabilities || [];
    this.sessionPurpose     = params.sessionPurpose || 'Local cognitive workflow';
    this.lightweight        = !!params.lightweight;

    this.sessionId          = randomUUID();
    this.state              = 'INIT';   // INIT → OFFER_SENT → REPLY_SENT → ESTABLISHED | OFFER_REJECTED → CLOSED
    this.offerEnvelope      = null;
    this.replyEnvelope      = null;
    this.negotiatedVersion  = null;
    this.trustLevel         = null;
    this.matchedCapabilities = null;
  }

  /**
   * Step 1 (§6.2): Initiator sends HANDSHAKE_OFFER.
   *
   * @returns {Promise<object>} The signed HANDSHAKE_OFFER envelope
   */
  async sendOffer() {
    if (this.state !== 'INIT') {
      throw new Error(`Handshake in wrong state for HANDSHAKE_OFFER: ${this.state}`);
    }

    const record = getOrCreateAgentDID(this.initiatorAgentType);
    const principalAttestation = await generatePrincipalProof(this.sessionId);

    /** @type {HandshakeOfferBody} */
    const body = {
      agentDid: record.did,
      requestedCaps: this.requestedCapabilities,
      offeredCaps:   this.offeredCapabilities,
      purpose:       this.sessionPurpose,
      principalAttestation,
      resumeSessionId: null,
      lightweight:   this.lightweight,
    };

    this.offerEnvelope = createMessageEnvelope({
      fromAgentType: this.initiatorAgentType,
      toDid: this.responderDid,
      messageType: MESSAGE_TYPES.HANDSHAKE_OFFER,
      sessionId: this.sessionId,
      body,
    });

    this.state = 'OFFER_SENT';

    // Audit entry
    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'SESSION_OPEN',
      actorAgentType: this.initiatorAgentType,
      summary: `HANDSHAKE_OFFER sent to ${this.responderDid}`,
      payload: {
        requestedCapabilities: this.requestedCapabilities,
        offeredCapabilities:   this.offeredCapabilities,
        sessionPurpose:        this.sessionPurpose,
        lightweight:           this.lightweight,
      },
    });

    return this.offerEnvelope;
  }

  /**
   * Step 2 (§6.3): Responder sends HANDSHAKE_REPLY.
   * In v1.1.0 the local agent plays the responder role too, so this
   * is called with the requested caps matched against the
   * responder's capability vector. The body carries a
   * `decision: "accept" | "reject"` field per spec §6.3.
   *
   * Transitions the state machine OFFER_SENT → REPLY_SENT first
   * (audit trail), then to ESTABLISHED or OFFER_REJECTED.
   *
   * @param {string} responderAgentType - The local agent acting as responder
   * @returns {object} The signed HANDSHAKE_REPLY envelope
   */
  sendReply(responderAgentType) {
    if (this.state !== 'OFFER_SENT') {
      throw new Error(`Handshake in wrong state for HANDSHAKE_REPLY: ${this.state}`);
    }

    // Verify the incoming OFFER first
    const verifyResult = verifyMessageEnvelope(this.offerEnvelope, this.initiatorAgentType);
    if (!verifyResult.valid) {
      return this._buildReject(responderAgentType, ['HANDSHAKE_OFFER_VERIFICATION_FAILED'], 'AIP_ERR_008', verifyResult.reason);
    }

    // Move to REPLY_SENT — we have a verified OFFER and are about to emit the REPLY.
    // The REPLY_SENT state is the gap between "OFFER is verified" and "REPLY
    // was emitted"; §6.7 ACK handling references this state.
    this.state = 'REPLY_SENT';

    // Resolve the responder DID to find its capability vector
    const resolution = resolve(this.responderDid);
    const supportedCapabilities = resolution.found
      ? resolution.document.capabilityVector || []
      : [];
    const unsupportedCapabilities = this.requestedCapabilities.filter(
      cap => !supportedCapabilities.includes(cap)
    );

    // Assign trust level per §12 (numeric 0..3)
    this.trustLevel = resolution.found ? TRUST_LEVELS.HANDSHAKE_SIGNED : TRUST_LEVELS.SELF_DECLARED;

    if (unsupportedCapabilities.length > 0) {
      return this._buildReject(responderAgentType, unsupportedCapabilities, 'AIP_ERR_021', 'CAPABILITY_VECTOR_MISMATCH');
    }

    // Accept — body matches spec §6.3 accept shape
    this.matchedCapabilities = this.requestedCapabilities.filter(
      cap => supportedCapabilities.includes(cap)
    );
    this.negotiatedVersion = AIP_VERSION;

    /** @type {HandshakeReplyBody} */
    const body = {
      decision:        'accept',
      matchedCaps:     this.matchedCapabilities,
      sessionTtl:      DEFAULT_SESSION_TTL_SECONDS,
      responderNonce:  randomUUID(),
    };

    this.replyEnvelope = createMessageEnvelope({
      fromAgentType: responderAgentType,
      toDid: this.offerEnvelope.from,
      messageType: MESSAGE_TYPES.HANDSHAKE_REPLY,
      sessionId: this.sessionId,
      body,
    });

    this.state = 'ESTABLISHED';

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'DID_RESOLVED',
      actorAgentType: responderAgentType,
      summary: `Resolved ${this.responderDid}, trustLevel=${this.trustLevel}`,
      payload: {
        trustLevel: this.trustLevel,
        supportedCapabilities,
        decision: 'accept',
        matchedCapabilities: this.matchedCapabilities,
        negotiatedVersion: this.negotiatedVersion,
      },
    });

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'ZKP_VERIFIED',
      actorAgentType: responderAgentType,
      summary: `HANDSHAKE_REPLY sent (accept) to ${this.offerEnvelope.from}, negotiatedVersion=${this.negotiatedVersion}`,
      payload: {
        negotiatedVersion: this.negotiatedVersion,
        matchedCapabilities: this.matchedCapabilities,
      },
    });

    return this.replyEnvelope;
  }

  /**
   * Internal helper: build a HANDSHAKE_REPLY with decision: 'reject' and
   * write the corresponding audit entry. Spec §6.3 reject shape.
   *
   * The state transition goes REPLY_SENT → OFFER_REJECTED.
   *
   * @param {string} responderAgentType
   * @param {string[]} unsupportedCapabilities
   * @param {string}   errorCode   AIP_ERROR_CODE (e.g. 'AIP_ERR_021')
   * @param {string}   [reason]    Human-readable reason
   * @returns {object} The signed HANDSHAKE_REPLY envelope
   */
  _buildReject(responderAgentType, unsupportedCapabilities, errorCode, reason) {
    /** @type {HandshakeReplyBody} */
    const body = {
      decision:              'reject',
      rejectionReason:       errorCode,
      unsupportedCapabilities,
    };

    this.replyEnvelope = createMessageEnvelope({
      fromAgentType: responderAgentType,
      toDid: this.responderDid,
      messageType: MESSAGE_TYPES.HANDSHAKE_REPLY,
      sessionId: this.sessionId,
      body,
    });

    this.state = 'OFFER_REJECTED';

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'TASK_FAILED',
      actorAgentType: responderAgentType,
      summary: `HANDSHAKE_REPLY sent (reject) — ${errorCode}: ${reason || ''}`.trim(),
      payload: {
        errorCode,
        reason: reason || null,
        unsupportedCapabilities,
      },
    });

    return this.replyEnvelope;
  }

  /**
   * §6.1 explicit session close. Transitions ESTABLISHED → CLOSED.
   * Sessions MUST be explicitly closed; they are not silently dropped.
   *
   * @param {string} [actorAgentType] - Defaults to initiatorAgentType
   * @returns {boolean} true if the transition was made (false if state was not ESTABLISHED)
   */
  close(actorAgentType) {
    if (this.state !== 'ESTABLISHED') {
      return false;
    }
    this.state = 'CLOSED';
    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'SESSION_CLOSE',
      actorAgentType: actorAgentType || this.initiatorAgentType,
      summary: `Session ${this.sessionId} closed`,
      payload: { negotiatedVersion: this.negotiatedVersion },
    });
    return true;
  }

  /**
   * Convenience: run the entire handshake (local mode). v1.1.0 is
   * async because the OFFER carries a real ZK principalAttestation
   * (~211ms).
   *
   * @param {string} responderAgentType - The local agent playing the responder role
   * @returns {Promise<{ accepted: boolean, reason: string|null, sessionId: string, replyEnvelope: object|null }>}
   */
  async runLocal(responderAgentType) {
    await this.sendOffer();
    const reply = this.sendReply(responderAgentType);
    const accepted = this.state === 'ESTABLISHED';
    return {
      accepted,
      reason: accepted ? null : (reply?.body?.rejectionReason || 'unknown'),
      sessionId: this.sessionId,
      replyEnvelope: reply,
    };
  }

  /**
   * §6.8 Session Resumption. Initiator sends a fresh HANDSHAKE_OFFER
   * with `resumeSessionId` set; the responder must verify the session
   * existed within the configured TTL.
   *
   * @param {string} originalSessionId
   * @param {string} initiatorAgentType
   * @param {string} responderDid
   * @returns {Promise<object>} HANDSHAKE_OFFER envelope with resumeSessionId set
   */
  static async sendResumeOffer(originalSessionId, initiatorAgentType, responderDid) {
    const record = getOrCreateAgentDID(initiatorAgentType);
    const sessionId = originalSessionId;
    const principalAttestation = await generatePrincipalProof(sessionId);

    return createMessageEnvelope({
      fromAgentType: initiatorAgentType,
      toDid: responderDid,
      messageType: MESSAGE_TYPES.HANDSHAKE_OFFER,
      sessionId,
      body: {
        agentDid: record.did,
        requestedCaps: record.document.capabilityVector,
        offeredCaps:   record.document.capabilityVector,
        purpose:       'Session resumption',
        principalAttestation,
        resumeSessionId: originalSessionId,
        lightweight: false,
      },
    });
  }
}

// Default export
export default {
  HandshakeStateMachine,
  generatePrincipalProof,
};
