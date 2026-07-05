// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file constants.js
 * @description AIP normative constants.
 * Authoritative source: docs/AIP-whitepaper.md (canonical) and
 * docs/aip-v1.0-spec.md (machine-readable companion).
 * See §3 conventions, §4 message envelope, §5 identity & attestation,
 * §6 handshake & session lifecycle, §7 task envelopes, §10 audit log,
 * §11 routing, §12 trust levels, §14 key management, §16 error codes.
 *
 * @module aip/constants
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

// ──────────────────────────────────────────────────────────────────────────
// AIP PROTOCOL VERSION
// Per spec §4.1 (envelope.aipVersion) and package.json. MAJOR.MINOR.PATCH.
// v1.1.0 is wire-breaking — envelope and audit field renames, default
// values corrected to canonical.
// ──────────────────────────────────────────────────────────────────────────
export const AIP_VERSION = '1.1.0';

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
// TASK TYPES (AIP §7.2 TaskEnvelope.taskType)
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
// WORKFLOW STATE MACHINE (AIP §13.3)
// Per spec §13.3 the normative transitions are:
//   PENDING → RUNNING → COMPLETE | FAILED | CANCELLED
// v1.0.1's AWAITING_APPROVAL / VETOED are host-side extensions and
// are NOT in the spec; v1.1.0 drops them from the canonical enum.
// Hosts that need a human-approval gate can layer it on top
// (e.g. via the OPALRunner beginPhase/endPhase hooks).
// ──────────────────────────────────────────────────────────────────────────
export const WORKFLOW_STATES = Object.freeze({
  PENDING:    'PENDING',
  RUNNING:    'RUNNING',
  COMPLETE:   'COMPLETE',
  FAILED:     'FAILED',
  CANCELLED:  'CANCELLED',
});

/** @type {Object.<string, string[]>} */
export const STATE_TRANSITIONS = Object.freeze({
  PENDING:   ['RUNNING', 'CANCELLED'],
  RUNNING:   ['COMPLETE', 'FAILED', 'CANCELLED'],
  COMPLETE:  [],
  FAILED:    [],
  CANCELLED: [],
});

// ──────────────────────────────────────────────────────────────────────────
// AUDIT EVENT TYPES (AIP §10.5)
// v1.1.0 keeps the v1.0.1 host-extension event types (CLASSIFICATION,
// ROUTING_DECISION, etc.) — they are explicitly permitted by §10.2 as
// host-supplied extensions. The normative list per §10.5 is a subset.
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
  ROUTING_DECISION:  'ROUTING_DECISION',
  ROUTING_FALLBACK:  'ROUTING_FALLBACK',
  DEPLOYMENT_REFUSED:'DEPLOYMENT_REFUSED',
  CONVERSATION_MESSAGE: 'CONVERSATION_MESSAGE',  // added AIP v1.0.1 (§10.4)
  // ── Connectors (AIP §10.2) ── first-party signal sources
  CONNECTOR_INGEST:     'CONNECTOR_INGEST',
  CONNECTOR_AUTH:       'CONNECTOR_AUTH',
});

// ──────────────────────────────────────────────────────────────────────────
// TRUST LEVELS (AIP §12.2)
//
// v1.1.0 adopts the spec's numeric 0..3 levels rather than the v1.0.1
// string enum. The numeric form is what the spec and whitepaper use;
// it interops with the spec's §5.3 trust claim.
//
//   0 — Self-declared, no attestation
//   1 — Signed handshake, no ZKP
//   2 — ZKP principal attestation per §5.3
//   3 — ZKP + multi-issuer (cross-corroborated)
//
// The legacy string form is kept as TRUST_LEVEL_NAMES for v1.0.1
// callers; new code should use the numeric constants directly.
// ──────────────────────────────────────────────────────────────────────────
export const TRUST_LEVELS = Object.freeze({
  SELF_DECLARED:    0,
  HANDSHAKE_SIGNED: 1,
  ZKP_ATTESTED:    2,
  MULTI_ISSUER:    3,
});

/**
 * @deprecated since v1.1.0 — use the numeric TRUST_LEVELS.
 * Kept for one release for v1.0.1 callers.
 */
export const TRUST_LEVEL_NAMES = Object.freeze({
  VERIFIED:    'VERIFIED',
  TRUSTED:     'TRUSTED',
  PROVISIONAL: 'PROVISIONAL',
  UNTRUSTED:   'UNTRUSTED',
});

// ──────────────────────────────────────────────────────────────────────────
// ERROR CODES (AIP §16 Error code registry)
//
// v1.1.0 expands the registry from 26 to 50 codes per spec §16.
// Codes 001-008 are the handshake/identity group, 009-011/027 are
// audit, 012-017/023 are task/result, 018-022/048 are capabilities/
// trust, 024-025/040-042 are sessions/resumption, 026/029-033/049-050
// are keys/attestation, 034-038 are routing/data class, 028/043-044
// are consent/scope, 045-047 are storage/transport.
//
// v1.0.1 codes 001-006 were given the wrong names in the v1.0.1 code
// (e.g. "UNTRUSTED_AGENT" instead of the spec's "HANDSHAKE_OFFER_EXPIRED");
// v1.1.0 corrects the names but keeps the same numeric codes (001-008)
// so audit logs that reference them remain interpretable.
// ──────────────────────────────────────────────────────────────────────────
export const AIP_ERROR_CODES = Object.freeze({
  // §16.1 Handshake and identity
  AIP_ERR_001: { code: 'AIP_ERR_001', name: 'HANDSHAKE_OFFER_EXPIRED',           retryable: true  },
  AIP_ERR_002: { code: 'AIP_ERR_002', name: 'HANDSHAKE_OFFER_REJECTED',          retryable: false },
  AIP_ERR_003: { code: 'AIP_ERR_003', name: 'HANDSHAKE_REPLY_INVALID',           retryable: false },
  AIP_ERR_004: { code: 'AIP_ERR_004', name: 'AGENT_DID_NOT_FOUND',               retryable: false },
  AIP_ERR_005: { code: 'AIP_ERR_005', name: 'AGENT_DID_REVOKED',                 retryable: false },
  AIP_ERR_006: { code: 'AIP_ERR_006', name: 'AGENT_DID_DOCUMENT_INVALID',        retryable: false },
  AIP_ERR_007: { code: 'AIP_ERR_007', name: 'HANDSHAKE_TIMEOUT',                 retryable: true  },
  AIP_ERR_008: { code: 'AIP_ERR_008', name: 'SIGNATURE_VERIFICATION_FAILED',     retryable: false },
  // §16.2 Audit
  AIP_ERR_009: { code: 'AIP_ERR_009', name: 'AUDIT_CHAIN_BROKEN',                retryable: false },
  AIP_ERR_010: { code: 'AIP_ERR_010', name: 'AUDIT_ENTRY_HASH_MISMATCH',         retryable: false },
  AIP_ERR_011: { code: 'AIP_ERR_011', name: 'AUDIT_WRITE_FAILED',                retryable: true  },
  AIP_ERR_027: { code: 'AIP_ERR_027', name: 'AUDIT_LOG_RETENTION_VIOLATED',      retryable: false },
  // §16.3 Task and result
  AIP_ERR_012: { code: 'AIP_ERR_012', name: 'TASK_PAYLOAD_INVALID',              retryable: false },
  AIP_ERR_013: { code: 'AIP_ERR_013', name: 'TASK_PAYLOAD_TOO_LARGE',            retryable: false },
  AIP_ERR_014: { code: 'AIP_ERR_014', name: 'TASK_DEADLINE_EXCEEDED',            retryable: true  },
  AIP_ERR_015: { code: 'AIP_ERR_015', name: 'UNKNOWN_TASK_TYPE',                 retryable: false },
  AIP_ERR_016: { code: 'AIP_ERR_016', name: 'TASK_RESULT_MISSING',               retryable: true  },
  AIP_ERR_017: { code: 'AIP_ERR_017', name: 'IDEMPOTENCY_KEY_CONFLICT',          retryable: false },
  AIP_ERR_023: { code: 'AIP_ERR_023', name: 'PAYLOAD_TOO_LARGE',                 retryable: false },
  // §16.4 Capabilities and trust
  AIP_ERR_018: { code: 'AIP_ERR_018', name: 'CAPABILITY_NOT_REGISTERED',         retryable: false },
  AIP_ERR_019: { code: 'AIP_ERR_019', name: 'CAPABILITY_REVOKED',                retryable: false },
  AIP_ERR_020: { code: 'AIP_ERR_020', name: 'CAPABILITY_EXPIRED',                retryable: false },
  AIP_ERR_021: { code: 'AIP_ERR_021', name: 'CAPABILITY_VECTOR_MISMATCH',        retryable: false },
  AIP_ERR_022: { code: 'AIP_ERR_022', name: 'PRINCIPAL_RATE_LIMIT_EXCEEDED',     retryable: true  },
  AIP_ERR_048: { code: 'AIP_ERR_048', name: 'PRINCIPAL_SUSPENDED',               retryable: false },
  // §16.5 Sessions and resumption
  AIP_ERR_024: { code: 'AIP_ERR_024', name: 'SESSION_RESUMPTION_TOKEN_INVALID',  retryable: false },
  AIP_ERR_025: { code: 'AIP_ERR_025', name: 'DELEGATION_CHAIN_DEPTH_EXCEEDED',   retryable: false },
  AIP_ERR_040: { code: 'AIP_ERR_040', name: 'SESSION_NOT_FOUND',                 retryable: false },
  AIP_ERR_041: { code: 'AIP_ERR_041', name: 'SESSION_CLOSED',                    retryable: false },
  AIP_ERR_042: { code: 'AIP_ERR_042', name: 'SESSION_TTL_EXCEEDED',              retryable: true  },
  // §16.6 Keys and attestation
  AIP_ERR_026: { code: 'AIP_ERR_026', name: 'KEY_ROTATION_GRACE_EXPIRED',        retryable: false },
  AIP_ERR_029: { code: 'AIP_ERR_029', name: 'ATTESTATION_PROOF_INVALID',         retryable: false },
  AIP_ERR_030: { code: 'AIP_ERR_030', name: 'ATTESTATION_NULLIFIER_REUSED',      retryable: false },
  AIP_ERR_031: { code: 'AIP_ERR_031', name: 'ATTESTATION_EPOCH_EXPIRED',         retryable: false },
  AIP_ERR_032: { code: 'AIP_ERR_032', name: 'ATTESTATION_CEREMONY_UNKNOWN',      retryable: false },
  AIP_ERR_033: { code: 'AIP_ERR_033', name: 'ATTESTATION_PUBLIC_INPUT_MISMATCH', retryable: false },
  AIP_ERR_049: { code: 'AIP_ERR_049', name: 'KEY_REVOKED',                       retryable: false },
  AIP_ERR_050: { code: 'AIP_ERR_050', name: 'KEY_NOT_FOUND',                     retryable: false },
  // §16.7 Routing and data class
  AIP_ERR_034: { code: 'AIP_ERR_034', name: 'ROUTING_CLASSIFICATION_FAILED',     retryable: true  },
  AIP_ERR_035: { code: 'AIP_ERR_035', name: 'ROUTING_NO_PROVIDER_AVAILABLE',     retryable: true  },
  AIP_ERR_036: { code: 'AIP_ERR_036', name: 'ROUTING_BUDGET_EXCEEDED',           retryable: true  },
  AIP_ERR_037: { code: 'AIP_ERR_037', name: 'ROUTING_PRIVACY_GATE_VIOLATION',    retryable: false },
  AIP_ERR_038: { code: 'AIP_ERR_038', name: 'ROUTING_OVERRIDE_REJECTED',         retryable: false },
  // §16.8 Consent and scope
  AIP_ERR_028: { code: 'AIP_ERR_028', name: 'CONSENT_SCOPE_REVOKED',             retryable: false },
  AIP_ERR_043: { code: 'AIP_ERR_043', name: 'CONSENT_REQUIRED',                  retryable: false },
  AIP_ERR_044: { code: 'AIP_ERR_044', name: 'CONSENT_GRANT_EXPIRED',             retryable: false },
  // §16.9 Storage and transport
  AIP_ERR_045: { code: 'AIP_ERR_045', name: 'STORAGE_BINDING_VIOLATION',         retryable: false },
  AIP_ERR_046: { code: 'AIP_ERR_046', name: 'TRANSPORT_DISCONNECTED',            retryable: true  },
  AIP_ERR_047: { code: 'AIP_ERR_047', name: 'TRANSPORT_TIMEOUT',                 retryable: true  },
  // ── §16.10 Envelope freshness and versioning (AIP v1.1.0) ──
  // Allocated in v1.1.0 to replace the v1.1.0 reuse of `AIP_ERR_020`
  // (CAPABILITY_EXPIRED) for `aipVersion` mismatch and `AIP_ERR_013`
  // (TASK_PAYLOAD_TOO_LARGE) for `issuedAt` clock-skew. The legacy codes
  // retain their original semantics and are no longer reused for
  // envelope-freshness / version-failure conditions. See CHANGELOG.md
  // "v1.1.0 — Day-0 cleanup" for the migration note.
  AIP_ERR_051: { code: 'AIP_ERR_051', name: 'ENVELOPE_VERSION_NOT_SUPPORTED',    retryable: false },
  AIP_ERR_052: { code: 'AIP_ERR_052', name: 'ENVELOPE_FRESHNESS_VIOLATION',      retryable: false },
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
// DEFAULT SESSION TTL (AIP §6.6 Session establishment)
// v1.1.0: 86400 seconds (24h) per spec §6.6. v1.0.1 had 3600 (1h).
// ──────────────────────────────────────────────────────────────────────────
export const DEFAULT_SESSION_TTL_SECONDS = 86400;

// ──────────────────────────────────────────────────────────────────────────
// DEFAULT DELEGATION DEPTH (AIP §7.4 Delegation)
// v1.1.0: 5 per spec §7.4. v1.0.1 had 2.
// ──────────────────────────────────────────────────────────────────────────
export const MAX_DELEGATION_DEPTH_DEFAULT =
  parseInt(process.env.AIP_MAX_DELEGATION_DEPTH || '5', 10);

// ──────────────────────────────────────────────────────────────────────────
// AUDIT RETENTION (AIP §10.3) — expressed in days
// Spec §10.3 mandates ≥ 365 days; v1.1.0 adopts the canonical default.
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

// ──────────────────────────────────────────────────────────────────────────
// AGENT CAPABILITY VECTORS (AIP §12.1)
//
// v1.1.0 corrects the v1.0.1 identifiers to the canonical
// `<domain>.<verb>[.<modifier>]` form per spec §12.1 and the
// whitepaper §2.1.
//
// v1.0.1 used mixed forms (e.g. `synthesize.code`, `analyze.code`,
// `delegate.activate`); the canonical form uses the agent's role
// as the domain and the verb/modifier as the suffix. Mapping:
//
//   synthesize.code        → build.code
//   synthesize.dag         → build.dag
//   validate.spec-compliance → build.validate
//   analyze.code           → review.code
//   analyze.security       → review.security
//   certify.artifact       → review.certify
//   delegate.activate      → deploy.activate
//   sign.aac               → deploy.sign
//   health-check.local     → deploy.health
//   research.deep          → research.deep         (unchanged)
//   research.signal-triggered → research.signal-triggered (unchanged)
//   memory.read            → memory.read           (unchanged)
//   memory.write.insights  → memory.write.insights (unchanged)
//
// New agent types added per whitepaper §2.1: ROUTER, EXECUTOR.
// ──────────────────────────────────────────────────────────────────────────
export const AGENT_CAPABILITIES = Object.freeze({
  RESEARCHER: ['research.deep', 'research.signal-triggered', 'memory.read', 'memory.write.insights'],
  BUILDER:    ['build.code', 'build.dag', 'build.validate'],
  REVIEWER:   ['review.code', 'review.security', 'review.certify'],
  DEPLOYER:   ['deploy.activate', 'deploy.sign', 'deploy.health'],
  ROUTER:     ['route.dispatch', 'route.classify'],
  EXECUTOR:   ['execute.task', 'execute.delegate'],
});

/** Map an agent's logical name to the canonical capability vector. */
export function capabilitiesFor(agentType) {
  return AGENT_CAPABILITIES[agentType] || [];
}

// ──────────────────────────────────────────────────────────────────────────
// AGENT TYPE REGISTRY (whitepaper §2.1)
//
// The canonical agent-type codes that go in the DID
// `did:aip:<agent-type-code>:<base32>`. The registry is the source
// of truth for which agent-type codes the package recognizes.
// ──────────────────────────────────────────────────────────────────────────
export const AGENT_TYPE_REGISTRY = Object.freeze([
  'RESEARCHER',
  'BUILDER',
  'REVIEWER',
  'DEPLOYER',
  'ROUTER',
  'EXECUTOR',
]);

/**
 * @param {string} agentType
 * @returns {boolean} true if the agent-type code is in the registry
 */
export function isRegisteredAgentType(agentType) {
  return AGENT_TYPE_REGISTRY.includes(String(agentType || '').toUpperCase());
}
