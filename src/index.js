// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file index.js
 * @description AIP v1.1.0 — public barrel for AIP v1.1.0.
 * All external callers import from this file.
 *
 * Usage:
 *   import {
 *     createMessageEnvelope, verifyMessageEnvelope,
 *     writeAuditEntry, verifyChain, listEntries,
 *     HandshakeStateMachine, OPALRunner, createWorkflow,
 *     buildTaskEnvelopeBody, createTaskEnvelope,
 *     buildResultEnvelopeBody, createResultEnvelope,
 *     AIPError,
 *     getOrCreateAgentDID, getAgentDIDDocument,
 *     AIP_VERSION,
 *   } from './aip/index.js';
 *
 * @module aip
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

// ── Constants ──────────────────────────────────────────────────────────
export {
  AIP_VERSION,
  MESSAGE_TYPES,
  TASK_TYPES,
  WORKFLOW_STATES,
  STATE_TRANSITIONS,
  AUDIT_EVENT_TYPES,
  TRUST_LEVELS,
  TRUST_LEVEL_NAMES,
  AIP_ERROR_CODES,
  REJECT_PAST_MS,
  REJECT_FUTURE_MS,
  DEFAULT_SESSION_TTL_SECONDS,
  MAX_DELEGATION_DEPTH_DEFAULT,
  AUDIT_RETENTION_DAYS,
  KEY_TYPE_ED25519,
  AGENT_CAPABILITIES,
  AGENT_TYPE_REGISTRY,
  isRegisteredAgentType,
  capabilitiesFor,
} from './constants.js';

// ── Canonical JSON (RFC 8785) ──────────────────────────────────────────
export { canonicalize } from './canonicalJson.js';

// ── Identity ───────────────────────────────────────────────────────────
export {
  getOrCreateAgentDID,
  getAgentDIDDocument,
  sign,
  sign as agentSign,
  verify,
  verify as agentVerify,
  rotateKey,
} from './agentDid.js';

// ── Peer registry ──────────────────────────────────────────────────────
export {
  register,
  resolve,
  cache,
  invalidateCache,
  agentTypeForDid,
  trustCache,
  isTrusted,
} from './peerRegistry.js';

// ── MessageEnvelope ────────────────────────────────────────────────────
export {
  createMessageEnvelope,
  verifyMessageEnvelope,
  clearMessageIdCache,
} from './messageEnvelope.js';

// ── Audit log ──────────────────────────────────────────────────────────
export {
  writeAuditEntry,
  verifyChain,
  listEntries,
} from './auditLog.js';

// ── Handshake ──────────────────────────────────────────────────────────
export {
  HandshakeStateMachine,
  generatePrincipalProof,
} from './handshake.js';

// ── ZK Attestation (AIP §5.3) ──────────────────────────────────────────
export {
  attest,
  verify_principal_attestation,
  CEREMONY_ID as AIP_CEREMONY_ID,
  PROVING_SYSTEM_ID as AIP_PROVING_SYSTEM_ID,
  proveWithCircuitInput,
  readVerificationKey,
  setCircuitsDir,
  EXPECTED_VKEY_SHA256,
} from './attestation.js';

export {
  CEREMONIES,
  PROVING_SYSTEMS,
  isCeremonyRegistered,
  isProvingSystemAllowed,
  getCeremony,
  getProvingSystem,
  listCeremonies,
  listProvingSystems,
} from './ceremonyRegistry.js';

export {
  hasSeen as hasSeenNullifier,
  record as recordNullifier,
  pruneOlderThan as pruneNullifiersOlderThan,
  list as listNullifiers,
  reset as resetNullifierStore,
  storePath as nullifierStorePath,
  RETENTION_EPOCHS as NULLIFIER_RETENTION_EPOCHS,
} from './nullifierStore.js';

// ── Task / Result / Error envelopes ────────────────────────────────────
export {
  buildTaskEnvelopeBody,
  createTaskEnvelope,
} from './taskEnvelope.js';

export {
  buildResultEnvelopeBody,
  createResultEnvelope,
} from './resultEnvelope.js';

export {
  buildErrorBody,
  createErrorEnvelope,
  AIPError,
} from './errorBody.js';

// ── Workflow / OPAL ────────────────────────────────────────────────────
export {
  createWorkflow,
  validateDAG,
  WorkflowStateMachine,
} from './workflow.js';

export {
  OPALRunner,
  OPAL_PHASES,
} from './opal.js';

// ── Agent Bus (AIP §6 message routing) ─────────────────────────────────
export {
  on as busOn,
  unregister as busUnregister,
  hasHandler as busHasHandler,
  send as busSend,
  receive as busReceive,
  request as busRequest,
  list as busListMessages,
  listConversations as busListConversations,
  logPath as busLogPath,
} from './agentBus.js';

// ── Dependency-injection seam (host identity + storage) ────────────────
export {
  setDIDProvider,
  getDIDProvider,
  setDataStore,
  getDataStore,
} from './didProvider.js';

// ── Convenience object (named re-exports aggregated for one-line import) ─
import * as canonicalize_      from './canonicalJson.js';
import * as agentDid_          from './agentDid.js';
import * as peerRegistry_      from './peerRegistry.js';
import * as messageEnvelope_   from './messageEnvelope.js';
import * as auditLog_          from './auditLog.js';
import * as handshake_         from './handshake.js';
import * as taskEnvelope_      from './taskEnvelope.js';
import * as resultEnvelope_    from './resultEnvelope.js';
import * as errorBody_         from './errorBody.js';
import * as workflow_          from './workflow.js';
import * as opal_              from './opal.js';
import * as attestation_       from './attestation.js';
import * as ceremonyRegistry_  from './ceremonyRegistry.js';
import * as nullifierStore_    from './nullifierStore.js';
import * as agentBus_          from './agentBus.js';

/** All AIP exports as a single object for ergonomic namespace import. */
export const AIP = {
  ...canonicalize_,
  ...agentDid_,
  ...peerRegistry_,
  ...messageEnvelope_,
  ...auditLog_,
  ...handshake_,
  ...taskEnvelope_,
  ...resultEnvelope_,
  ...errorBody_,
  ...workflow_,
  ...opal_,
  ...attestation_,
  ...ceremonyRegistry_,
  ...nullifierStore_,
  ...agentBus_,
};

// Default export — the AIP namespace object
export default AIP;
