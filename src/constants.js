// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file constants.js
 * @description AIP normative constants.
 * Authoritative source: docs/aip-v1.0-spec.md (v1.0.1, normative).
 * See §3 conventions, §4 message envelope, §5 identity & attestation,
 * §6 handshake & session lifecycle, §7 task envelopes, §10 audit log,
 * §11 routing, §12 trust levels, §14 key management, §16 error codes.
 *
 * @module aip/constants
 * @author AIP Protocol contributors
 * @version 1.0.1
 */

// ──────────────────────────────────────────────────────────────────────────
// AIP PROTOCOL VERSION
// Per spec §4.1 (envelope.aipVersion) and package.json. MAJOR.MINOR.PATCH.
// ──────────────────────────────────────────────────────────────────────────
export const AIP_VERSION = '1.0.1';

export const AIP_NAMESPACE = process.env.AIP_NAMESPACE || 'aip';

// ──────────────────────────────────────────────────────────────────────────
// MESSAGE TYPES (AIP §4.2 Message types)
// Enum: HANDSHAKE_OFFER | HANDSHAKE_REPLY | TASK | RESULT | ERROR
//       | AUDIT | ROUTING_DECISION | KEY_ROTATION | REVOCATION | ACK
// ──────────────────────────────────────────────────────────────────────────
export const MESSAGE_TYPES = Object.freeze({
  HANDSHAKE_OFFER:    'HANDSHAKE_OFFER',
  HANDSHAKE_REPLY:    'HANDSHAKE_REPLY',
  TASK:               'TASK',
  RESULT:             'RESULT',
  ERROR:              'ERROR',
  AUDIT:              'AUDIT',
  ROUTING_DECISION:   'ROUTING_DECISION',
  KEY_ROTATION:       'KEY_ROTATION',
  REVOCATION:         'REVOCATION',
  ACK:                'ACK',
});

// ──────────────────────────────────────────────────────────────────────────
// TASK TYPES (AIP §7.1 TaskEnvelope.taskType)
// ──────────────────────────────────────────────────────────────────────────
export const TASK_TYPES = Object.freeze({
  RESEARCH:  'research',
  ANALYZE:   'analyze',
  CONTENT:   'content',
  CONSULT:   'consult',
  SYNTHESIZE:'synthesize',
  DELEGATE:  'delegate',
});

// ──────────────────────────────────────────────────────────────────────────
// WORKFLOW STATE MACHINE (AIP §13.1)
// Next permitted states for each current state.
// ──────────────────────────────────────────────────────────────────────────
export const WORKFLOW_STATES = Object.freeze({
  PENDING:             'PENDING',
  RUNNING:             'RUNNING',
  AWAITING_APPROVAL:   'AWAITING_APPROVAL',
  COMPLETE:            'COMPLETE',
  FAILED:              'FAILED',
  VETOED:              'VETOED',
});

/** @type {Object.<string, string[]>} */
export const STATE_TRANSITIONS = Object.freeze({
  PENDING:           ['RUNNING', 'VETOED'],
  RUNNING:           ['AWAITING_APPROVAL', 'COMPLETE', 'FAILED'],
  AWAITING_APPROVAL: ['COMPLETE', 'VETOED'],
  COMPLETE:          [],
  FAILED:            [],
  VETOED:            [],
});

// ──────────────────────────────────────────────────────────────────────────
// AUDIT EVENT TYPES (AIP §10.2)
// ──────────────────────────────────────────────────────────────────────────
export const AUDIT_EVENT_TYPES = Object.freeze({
  SESSION_OPEN:    'SESSION_OPEN',
  SESSION_CLOSE:   'SESSION_CLOSE',
  TASK_SUBMITTED:  'TASK_SUBMITTED',
  TASK_STARTED:    'TASK_STARTED',
  TASK_COMPLETE:   'TASK_COMPLETE',
  TASK_FAILED:     'TASK_FAILED',
  PRINCIPAL_VETO:  'PRINCIPAL_VETO',
  KEY_ROTATION:    'KEY_ROTATION',
  DID_RESOLVED:    'DID_RESOLVED',
  ZKP_VERIFIED:    'ZKP_VERIFIED',
  // ── Host-supplied event types (AIP §10.2 allows hosts to register additional
  //    event types; see setExtensionEventTypes() in didProvider.js for the
  //    registry seam). These defaults are stable across AIP v1.0 hosts and
  //    may be overridden by the host application. ──
  CLASSIFICATION:    'CLASSIFICATION',
  ROUTING_DECISION:  'ROUTING_DECISION',     // also defined in AIP §11.4
  ROUTING_FALLBACK:  'ROUTING_FALLBACK',
  DEPLOYMENT_REFUSED:'DEPLOYMENT_REFUSED',
  CONVERSATION_MESSAGE: 'CONVERSATION_MESSAGE',  // added AIP v1.0.1 (§10.4)
  // ── Connectors (AIP §10.2) ── first-party signal sources
  CONNECTOR_INGEST:     'CONNECTOR_INGEST',
  CONNECTOR_AUTH:       'CONNECTOR_AUTH',
});

// ──────────────────────────────────────────────────────────────────────────
// TRUST LEVELS (AIP §12.1)
// ──────────────────────────────────────────────────────────────────────────
export const TRUST_LEVELS = Object.freeze({
  VERIFIED:    'VERIFIED',
  TRUSTED:     'TRUSTED',
  PROVISIONAL: 'PROVISIONAL',
  UNTRUSTED:   'UNTRUSTED',
});

// ──────────────────────────────────────────────────────────────────────────
// ERROR CODES (AIP §16 Error code registry)
// ──────────────────────────────────────────────────────────────────────────
export const AIP_ERROR_CODES = Object.freeze({
  AIP_ERR_001: { code: 'AIP_ERR_001', name: 'UNTRUSTED_AGENT',              retryable: false },
  AIP_ERR_002: { code: 'AIP_ERR_002', name: 'CAPABILITY_NOT_MET',           retryable: false },
  AIP_ERR_003: { code: 'AIP_ERR_003', name: 'RATE_LIMIT_EXCEEDED',          retryable: true  },
  AIP_ERR_004: { code: 'AIP_ERR_004', name: 'DID_RESOLUTION_FAILED',        retryable: true  },
  AIP_ERR_005: { code: 'AIP_ERR_005', name: 'SIGNATURE_INVALID',            retryable: false },
  AIP_ERR_006: { code: 'AIP_ERR_006', name: 'SCHEMA_INVALID',               retryable: false },
  AIP_ERR_007: { code: 'AIP_ERR_007', name: 'ZKP_VERIFICATION_FAILED',      retryable: false },
  AIP_ERR_008: { code: 'AIP_ERR_008', name: 'TIMEOUT',                      retryable: true  },
  AIP_ERR_009: { code: 'AIP_ERR_009', name: 'CONFIDENCE_BELOW_THRESHOLD',   retryable: true  },
  AIP_ERR_010: { code: 'AIP_ERR_010', name: 'PRINCIPAL_VETO',               retryable: false },
  AIP_ERR_011: { code: 'AIP_ERR_011', name: 'AUDIT_WRITE_FAILED',           retryable: true  },
  AIP_ERR_012: { code: 'AIP_ERR_012', name: 'DUPLICATE_MESSAGE_ID',         retryable: false },
  AIP_ERR_013: { code: 'AIP_ERR_013', name: 'TIMESTAMP_OUT_OF_RANGE',       retryable: false },
  AIP_ERR_014: { code: 'AIP_ERR_014', name: 'WORKFLOW_DAG_INVALID',         retryable: false },
  AIP_ERR_015: { code: 'AIP_ERR_015', name: 'DELEGATION_CHAIN_INVALID',     retryable: false },
  AIP_ERR_016: { code: 'AIP_ERR_016', name: 'SESSION_EXPIRED',              retryable: false },
  AIP_ERR_017: { code: 'AIP_ERR_017', name: 'KEY_REVOKED',                  retryable: false },
  AIP_ERR_018: { code: 'AIP_ERR_018', name: 'APPROVAL_TIMEOUT',             retryable: false },
  AIP_ERR_019: { code: 'AIP_ERR_019', name: 'PROOF_REUSE_DETECTED',         retryable: false },
  AIP_ERR_020: { code: 'AIP_ERR_020', name: 'VERSION_NOT_SUPPORTED',        retryable: false },
  // ── Attestation errors (AIP §5.3 / §16.6 — added v1.0.1) ──
  AIP_ERR_029: { code: 'AIP_ERR_029', name: 'ATTESTATION_PROOF_INVALID',    retryable: false },
  AIP_ERR_030: { code: 'AIP_ERR_030', name: 'ATTESTATION_NULLIFIER_REUSED', retryable: false },
  AIP_ERR_031: { code: 'AIP_ERR_031', name: 'ATTESTATION_EPOCH_EXPIRED',    retryable: false },
  AIP_ERR_032: { code: 'AIP_ERR_032', name: 'ATTESTATION_CEREMONY_UNKNOWN', retryable: false },
  AIP_ERR_033: { code: 'AIP_ERR_033', name: 'ATTESTATION_PUBLIC_INPUT_MISMATCH', retryable: false },
});

// ──────────────────────────────────────────────────────────────────────────
// REPLAY WINDOWS (AIP §4.4 Freshness)
// Timestamps older than REJECT_PAST_MS are rejected;
// newer than REJECT_FUTURE_MS are rejected.
// Asymmetric: 5-min past for network delay, 60-sec future for replay.
// ──────────────────────────────────────────────────────────────────────────
export const REJECT_PAST_MS   = 300_000; // 5 minutes
export const REJECT_FUTURE_MS =  60_000; // 60 seconds

// ──────────────────────────────────────────────────────────────────────────
// DEFAULT SESSION TTL (AIP §6.4 Session establishment)
// ──────────────────────────────────────────────────────────────────────────
export const DEFAULT_SESSION_TTL_SECONDS = 3600;

// ──────────────────────────────────────────────────────────────────────────
// DEFAULT DELEGATION DEPTH (AIP §5.4 Delegation)
// ──────────────────────────────────────────────────────────────────────────
export const MAX_DELEGATION_DEPTH_DEFAULT =
  parseInt(process.env.AIP_MAX_DELEGATION_DEPTH || '2', 10);

// ──────────────────────────────────────────────────────────────────────────
// AUDIT RETENTION (AIP §10.4) — expressed in days
// ──────────────────────────────────────────────────────────────────────────
export const AUDIT_RETENTION_DAYS = Object.freeze({
  STANDARD:  90,
  VETO:     365,
  KEY:      730,
  ZKP:      180,
});

// ──────────────────────────────────────────────────────────────────────────
// KEY TYPE (AIP §5.2 Verification method)
// W3C DID-compliant verification key type for Ed25519.
// ──────────────────────────────────────────────────────────────────────────
export const KEY_TYPE_ED25519 = 'Ed25519VerificationKey2020';

/** Canonical capability vector shared by every AIP-conformant agent. */
export const AGENT_CAPABILITIES = Object.freeze({
  RESEARCHER: ['research.deep', 'research.signal-triggered', 'memory.read', 'memory.write.insights'],
  BUILDER:    ['synthesize.code', 'synthesize.dag', 'validate.spec-compliance'],
  REVIEWER:   ['analyze.code', 'analyze.security', 'certify.artifact'],
  DEPLOYER:   ['delegate.activate', 'sign.aac', 'health-check.local'],
});

/** Map an agent's logical name to the canonical capability vector. */
export function capabilitiesFor(agentType) {
  return AGENT_CAPABILITIES[agentType] || [];
}
