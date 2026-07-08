// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file auditLog.js
 * @description AIP v1.1.0 §10 Audit Model — hash-chained, signed audit log.
 * Each AuditEntry contains the SHA-256 hex digest of the immediately preceding
 * entry's canonical JSON, anchoring the chain per §10.2.
 *
 * v1.1.0 wire shape (canonical per spec §10.1):
 *   {
 *     entryId:        string,   // UUIDv7 (was: auditId in v1.0.1)
 *     aipVersion:     string,   // "1.1.0" (added v1.1.0)
 *     sessionId:      string,
 *     taskId:         string?,
 *     eventType:      AUDIT_EVENT_TYPES,
 *     actorAgentType: string,   // was: actorDID in v1.0.1
 *     summary:        string,
 *     payload:        object,
 *     issuedAt:       ISO-8601, // was: timestamp in v1.0.1
 *     previousHash:   hex|null, // was: previousEntryHash in v1.0.1
 *     entryHash:      hex,      // unchanged
 *     signature:      base64url,
 *   }
 *
 * The first entry in a session (event type SESSION_OPEN) sets
 * previousHash to null per spec §10.2. Each subsequent entry references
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
 * @version 1.1.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash, randomUUID } from 'crypto';
import { canonicalize } from './canonicalJson.js';
import { AIP_VERSION } from './constants.js';
import { getDIDProvider } from './didProvider.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOG_PATH = path.join(__dirname, '..', 'aip_audit.jsonl');
// Read the env var at *write* time, not at module-load time. This lets
// hosts (and the dev-logs scaffold) redirect the log path per-call
// without re-importing the module. Returns the env var's value if set,
// otherwise the package default. (Why a function: an IIFE evaluates
// once at module load, which is the bug we're fixing.)
function currentLogPath() {
  return process.env.AIP_AUDIT_LOG_PATH || DEFAULT_LOG_PATH;
}
const DEFAULT_DID_STORE = path.join(__dirname, '..', 'aip_dids.json');
const DID_STORE_PATH = process.env.AIP_DIDS_PATH || DEFAULT_DID_STORE;

// In-memory index of the latest entry per session, for hash chaining.
// Keyed by the current log file path; the same sessionId in a
// different log file is treated as a separate chain.
const _latestPerSession = new Map(); // sessionId → AuditEntry (last written)
const _latestPerPath = new Map();    // sessionId → logPath (last seen for this sessionId)

let _indexRebuilt = false;
let _indexedPath = null;

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §10.1 v1.1.0)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} AuditEntry
 * @property {string}   entryId
 * @property {string}   aipVersion
 * @property {string}   sessionId
 * @property {string|null} taskId
 * @property {string}   eventType
 * @property {string}   issuedAt
 * @property {string}   actorAgentType
 * @property {string}   summary
 * @property {object}   payload
 * @property {string|null} previousHash   SHA-256 of the prior entry's canonical body (or null on first)
 * @property {string}   entryHash         SHA-256 of canonical-JSON of the entry body (everything except `signature`)
 * @property {string}   signature
 */

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: load existing entries
// ──────────────────────────────────────────────────────────────────────────

function loadEntries() {
  try {
    const raw = fs.readFileSync(currentLogPath(), 'utf8');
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
  const path = currentLogPath();
  if (_indexRebuilt && _indexedPath === path) return;
  const entries = loadEntries();
  _latestPerSession.clear();
  _latestPerPath.clear();
  for (const entry of entries) {
    if (!entry.sessionId) continue;
    _latestPerSession.set(entry.sessionId, entry);
    _latestPerPath.set(entry.sessionId, path);
  }
  _indexRebuilt = true;
  _indexedPath = path;
}

function appendLine(line) {
  const dir = path.dirname(currentLogPath());
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(currentLogPath(), line + '\n', 'utf8');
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

  // Compute previousHash per §10.2: it must equal the prior
  // entry's `entryHash`, which is the SHA-256 of the prior body
  // *without* its own `entryHash` and `signature` fields. We must
  // strip both — otherwise the chain anchor would include the prior
  // entry's self-referential hash.
  const prev = _latestPerSession.get(params.sessionId);
  let previousHash;
  if (prev) {
    const { signature: _sig, entryHash: _entryHash, ...prevBody } = prev;
    previousHash = createHash('sha256')
      .update(canonicalize(prevBody))
      .digest('hex');
  } else {
    // First entry in this session — null per §10.2
    previousHash = null;
  }

  // Build the unsigned entry. `entryHash` is the SHA-256 of the
  // canonical JSON of this body (everything except `signature`); the
  // *next* entry's `previousHash` will reference it.
  const unsignedEntry = {
    entryId:         randomUUID(),
    aipVersion:      AIP_VERSION,
    sessionId:       params.sessionId,
    taskId:          params.taskId ?? null,
    eventType:       params.eventType,
    issuedAt:        now,
    actorAgentType:  params.actorAgentType,
    summary:         params.summary || '',
    payload:         params.payload || {},
    previousHash,
  };

  // Sign canonical JSON of unsigned entry (§10.1), then compute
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
 * Walks all entries in order and recomputes each entry's previousHash,
 * confirming the chain has not been tampered with. Verifies each entry's
 * Ed25519 signature against the actor's AgentDID public key.
 *
 * Tolerant of v1.0.1 entries (uses the legacy `previousEntryHash` and
 * `auditId` names) so logs written by v1.0.1 can still be verified.
 *
 * @param {string} sessionId
 * @returns {{valid: boolean, brokenAt: number|null, totalEntries: number, reason: string|null, version: string}}
 */
export function verifyChain(sessionId) {
  rebuildIndex();

  const entries = loadEntries().filter(e => e.sessionId === sessionId);
  if (entries.length === 0) {
    return { valid: true, brokenAt: null, totalEntries: 0, reason: 'Session has no audit entries', version: AIP_VERSION };
  }

  // Determine log version by inspecting first entry shape
  const sample = entries[0];
  const isLegacy = !sample.aipVersion || !!sample.auditId;
  const LEGACY = isLegacy;

  // The "anchor" for the first entry: null per §10.2.
  let expectedPrevHash = null;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const entryId = entry.entryId || entry.auditId;
    const previousHashField = LEGACY ? 'previousEntryHash' : 'previousHash';
    const entryActorDID = entry.actorDID;       // legacy
    const entryActorType = entry.actorAgentType; // v1.1.0
    const entryIssuedAt  = entry.issuedAt || entry.timestamp;
    const entrySummary   = entry.summary;
    const entryPayload   = entry.payload;

    // Verify signature (covers everything except `signature` itself)
    const { signature, entryHash: _entryHash, ...unsigned } = entry;
    const canonical = canonicalize(unsigned);

    // Resolve agent type from DID for signature verification.
    // v1.1.0 stores actorAgentType directly; v1.0.1 stored actorDID
    // and we must look up the agent type from the local DID registry.
    let agentType = entryActorType;
    if (!agentType && entryActorDID) {
      agentType = lookupAgentTypeForDID(entryActorDID);
    }
    if (!agentType) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `No local agent type for entry ${entryId}; cannot verify signature`,
        version: AIP_VERSION,
      };
    }
    if (!getDIDProvider().verify(agentType, signature, canonical)) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `Signature invalid for AuditEntry ${entryId}`,
        version: AIP_VERSION,
      };
    }

    // Verify previousHash matches expected anchor
    const prevInEntry = entry[previousHashField];
    if (prevInEntry !== expectedPrevHash) {
      return {
        valid: false,
        brokenAt: i,
        totalEntries: entries.length,
        reason: `Hash chain broken at entry ${i} (entryId ${entryId}); expected ${expectedPrevHash}, got ${prevInEntry}`,
        version: AIP_VERSION,
      };
    }

    // Verify entryHash is the SHA-256 of the body (spec §10.2).
    // Tolerate legacy entries written before the `entryHash` field
    // existed by re-deriving it from the canonical body when missing.
    if (entry.entryHash !== undefined) {
      const recomputedEntryHash = createHash('sha256').update(canonical).digest('hex');
      if (entry.entryHash !== recomputedEntryHash) {
        return {
          valid: false,
          brokenAt: i,
          totalEntries: entries.length,
          reason: `entryHash mismatch at entry ${i} (entryId ${entryId}); body does not match declared entryHash`,
          version: AIP_VERSION,
        };
      }
    }

    // Advance: the next entry's previousHash must equal this entry's entryHash
    if (entry.entryHash !== undefined) {
      expectedPrevHash = entry.entryHash;
    } else {
      // Legacy entry without entryHash: re-derive
      expectedPrevHash = createHash('sha256').update(canonical).digest('hex');
    }
  }

  return {
    valid: true,
    brokenAt: null,
    totalEntries: entries.length,
    reason: null,
    version: AIP_VERSION,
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
