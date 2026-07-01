// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file auditLog.js
 * @description AIP v1.0 §10 Audit Model — hash-chained, signed audit log.
 * Each AuditEntry contains the SHA-256 hex digest of the immediately preceding
 * entry's canonical JSON, anchoring the chain per §10.3.
 *
 * The first entry in a session (event type SESSION_OPEN) sets
 * previousEntryHash to SHA-256(sessionId). Each subsequent entry references
 * the hash of the prior entry, making retroactive tampering detectable:
 * altering any entry invalidates all subsequent entries' hash references.
 *
 * O(n) chain verification via verifyChain(sessionId).
 *
 * Per AIP §11 audit philosophy: "If it happened in AIP, it has an audit record.
 * If it has no audit record, it did not happen — from the protocol's
 * perspective, it was unauthorized action."
 *
 * @module aip/auditLog
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash, randomUUID } from 'crypto';
import { canonicalize } from './canonicalJson.js';
import { getDIDProvider } from './didProvider.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOG_PATH = path.join(__dirname, '..', 'aip_audit.jsonl');
const LOG_PATH = process.env.AIP_AUDIT_LOG_PATH || DEFAULT_LOG_PATH;
const DEFAULT_DID_STORE = path.join(__dirname, '..', 'aip_dids.json');
const DID_STORE_PATH = process.env.AIP_DIDS_PATH || DEFAULT_DID_STORE;

// In-memory index of the latest entry per session, for hash chaining.
const _latestPerSession = new Map(); // sessionId → AuditEntry (last written)

let _indexRebuilt = false;

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §10.2)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} AuditEntry
 * @property {string}   auditId
 * @property {string}   sessionId
 * @property {string|null} taskId
 * @property {string}   eventType
 * @property {string}   timestamp
 * @property {string}   actorDID
 * @property {string}   summary
 * @property {object}   payload
 * @property {string}   entryHash           SHA-256 of canonical-JSON of the
 *   entry body (everything except `signature`). Per AIP §10.3, each
 *   entry's `previousEntryHash` MUST equal the prior entry's `entryHash`.
 * @property {string}   previousEntryHash   SHA-256 of the prior entry's
 *   canonical body (i.e. prior entry's `entryHash`). Anchored to
 *   SHA-256(sessionId) for the first entry in a session.
 * @property {string}   signature
 */

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: load existing entries
// ──────────────────────────────────────────────────────────────────────────

function loadEntries() {
  try {
    const raw = fs.readFileSync(LOG_PATH, 'utf8');
    return raw
      .split('\n')
      .filter(line => line.trim().length > 0)
      .map((line, idx) => {
        try { return JSON.parse(line); }
        catch (err) {
          throw new Error(`AIP audit log corruption at line ${idx + 1}: ${err.message}`);
        }
      });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function rebuildIndex() {
  if (_indexRebuilt) return;
  const entries = loadEntries();
  for (const entry of entries) {
    if (!entry.sessionId) continue;
    _latestPerSession.set(entry.sessionId, entry);
  }
  _indexRebuilt = true;
}

function appendLine(line) {
  const dir = path.dirname(LOG_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(LOG_PATH, line + '\n', 'utf8');
}

function loadDIDStore() {
  try {
    const raw = fs.readFileSync(DID_STORE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return { dids: {} };
    throw err;
  }
}

function lookupAgentTypeForDID(did) {
  const store = loadDIDStore();
  return store.dids[did]?.agentType ?? null;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: writeAuditEntry
// ──────────────────────────────────────────────────────────────────────────

/**
 * Write a hash-chained AuditEntry to the AIP audit log.
 *
 * @param {object}   params
 * @param {string}   params.sessionId
 * @param {string|null} [params.taskId=null]
 * @param {string}   params.eventType
 * @param {string}   params.actorAgentType
 * @param {string}   [params.summary='']
 * @param {object}   [params.payload={}]
 * @returns {AuditEntry}
 * @throws {Error} AIP_ERR_011 (AUDIT_WRITE_FAILED) if the write fails.
 */
export function writeAuditEntry(params) {
  if (!params || !params.sessionId)   throw new Error('writeAuditEntry: sessionId required');
  if (!params.eventType)              throw new Error('writeAuditEntry: eventType required');
  if (!params.actorAgentType)         throw new Error('writeAuditEntry: actorAgentType required');

  rebuildIndex();

  // The DIDProvider supplies identity; the AIP module never hardcodes
  // the controller or principal. The provider is registered once at
  // startup (at startup by the host's DIDProvider wrapper).
  const { getDID: getDIDFn, sign: signFn } = getDIDProvider();
  const agentRecord = getDIDFn(params.actorAgentType);
  const now = new Date().toISOString();

  // Compute previousEntryHash per §10.3: it must equal the prior
  // entry's `entryHash`, which is the SHA-256 of the prior body
  // *without* its own `entryHash` and `signature` fields. We must
  // strip both — otherwise the chain anchor would include the prior
  // entry's self-referential hash.
  const prev = _latestPerSession.get(params.sessionId);
  let previousEntryHash;
  if (prev) {
    const { signature: _sig, entryHash: _entryHash, ...prevBody } = prev;
    previousEntryHash = createHash('sha256')
      .update(canonicalize(prevBody))
      .digest('hex');
  } else {
    // First entry in this session — anchor to SHA-256(sessionId)
    previousEntryHash = createHash('sha256')
      .update(params.sessionId)
      .digest('hex');
  }

  // Build the unsigned entry. `entryHash` is the SHA-256 of the
  // canonical JSON of this body (everything except `signature`); the
  // *next* entry's `previousEntryHash` will reference it. This is the
  // spec-mandated field that lets a third-party verifier walk the
  // chain using the per-entry hash directly, without re-deriving it
  // from the body.
  const unsignedEntry = {
    auditId:           randomUUID(),
    sessionId:         params.sessionId,
    taskId:            params.taskId ?? null,
    eventType:         params.eventType,
    timestamp:         now,
    actorDID:          agentRecord.did,
    summary:           params.summary || '',
    payload:           params.payload || {},
    previousEntryHash,
  };

  // Sign canonical JSON of unsigned entry (§10.2), then compute
  // entryHash from the unsigned body (the spec requires the hash to
  // cover the body, not the body+signature).
  const canonical = canonicalize(unsignedEntry);
  const signature = signFn(params.actorAgentType, canonical);
  const entryHash = createHash('sha256').update(canonical).digest('hex');

  const entry = { ...unsignedEntry, entryHash, signature };

  // Append to disk. If the write fails, throw AIP_ERR_011.
  try {
    appendLine(JSON.stringify(entry));
  } catch (err) {
    const errObj = new Error(`AUDIT_WRITE_FAILED: ${err.message}`);
    errObj.code = 'AIP_ERR_011';
    throw errObj;
  }

  // Update in-memory chain anchor
  _latestPerSession.set(params.sessionId, entry);

  return entry;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: verifyChain
// ──────────────────────────────────────────────────────────────────────────

/**
 * Verify the integrity of the hash chain for a given session.
 * Walks all entries in order and recomputes each entry's previousEntryHash,
 * confirming the chain has not been tampered with. Verifies each entry's
 * Ed25519 signature against the actor's AgentDID public key.
 *
 * @param {string} sessionId
 * @returns {{valid: boolean, brokenAt: number|null, totalEntries: number, reason: string|null}}
 */
export function verifyChain(sessionId) {
  rebuildIndex();

  const entries = loadEntries().filter(e => e.sessionId === sessionId);
  if (entries.length === 0) {
    return { valid: true, brokenAt: null, totalEntries: 0, reason: 'Session has no audit entries' };
  }

  // The "anchor" for the first entry: SHA-256(sessionId)
  let expectedPrevHash = createHash('sha256').update(sessionId).digest('hex');

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];

    // Verify signature (covers everything except `signature` itself)
    const { signature, entryHash: _entryHash, ...unsigned } = entry;
    const canonical = canonicalize(unsigned);
    const agentType = lookupAgentTypeForDID(entry.actorDID);
    if (!agentType) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `No local agent type for DID ${entry.actorDID}; cannot verify signature`,
      };
    }
    if (!getDIDProvider().verify(agentType, signature, canonical)) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `Signature invalid for AuditEntry ${entry.auditId}`,
      };
    }

    // Verify previousEntryHash matches expected anchor
    if (entry.previousEntryHash !== expectedPrevHash) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `Hash chain broken at entry ${i} (auditId ${entry.auditId}); expected ${expectedPrevHash}, got ${entry.previousEntryHash}`,
      };
    }

    // Verify entryHash is the SHA-256 of the body (spec §10.3).
    // Tolerate legacy entries written before the `entryHash` field
    // existed by re-deriving it from the canonical body when missing.
    const recomputedEntryHash = createHash('sha256').update(canonical).digest('hex');
    if (entry.entryHash !== undefined && entry.entryHash !== recomputedEntryHash) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `entryHash mismatch at entry ${i} (auditId ${entry.auditId}); body does not match declared entryHash`,
      };
    }

    // Advance: the next entry's previousEntryHash must equal this entry's entryHash
    expectedPrevHash = recomputedEntryHash;
  }

  return {
    valid: true,
    brokenAt: null,
    totalEntries: entries.length,
    reason: null,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: listEntries
// ──────────────────────────────────────────────────────────────────────────

/**
 * List audit entries with optional filters, newest first.
 *
 * @param {object}   [options]
 * @param {string}   [options.sessionId]
 * @param {string}   [options.eventType]
 * @param {number}   [options.limit=50]
 * @returns {AuditEntry[]}
 */
export function listEntries(options = {}) {
  const { sessionId, eventType, limit = 50 } = options;
  rebuildIndex();
  let entries = loadEntries();
  if (sessionId)  entries = entries.filter(e => e.sessionId === sessionId);
  if (eventType)  entries = entries.filter(e => e.eventType === eventType);
  return entries.slice(-limit).reverse();
}

// Default export
export default {
  writeAuditEntry,
  verifyChain,
  listEntries,
};