// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file peerRegistry.js
 * @description AIP v1.0 §8.3 DID Resolution — local DID cache backed by the
 * aip_dids.json store. In v0.1 (local-only mode), resolution is a direct
 * lookup. v0.2 will add an actual AIP DID registry client.
 *
 * Per AIP §5.5, key rotation grace period is 24 hours; during that window,
 * both old and new keys are accepted. After grace elapses, revoked keys are
 * rejected (verifier must check `record.revokedAt`).
 *
 * @module aip/peerRegistry
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDIDProvider } from './didProvider.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STORE = path.join(__dirname, '..', 'aip_dids.json');
const DID_STORE_PATH = process.env.AIP_DIDS_PATH || DEFAULT_STORE;

// 24-hour key rotation grace period (AIP §5.5)
const KEY_ROTATION_GRACE_MS = 24 * 60 * 60 * 1000;

// Per-DID in-memory cache: did → { record, cachedAt, ttlMs }
const _cache = new Map();

const DEFAULT_TTL_MS = 5_000; // §8.3: resolution must complete within 5 seconds

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} ResolutionResult
 * @property {boolean}      found
 * @property {object|null}  document   AgentDIDDocument (per §5.2)
 * @property {string|null}  reason     Failure reason when found=false
 * @property {string|null}  errorCode  AIP_ERR_xxx
 */

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: load registry from disk
// ──────────────────────────────────────────────────────────────────────────

function loadRegistry() {
  try {
    const raw = fs.readFileSync(DID_STORE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return { dids: {} };
    throw err;
  }
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: register
// ──────────────────────────────────────────────────────────────────────────

/**
 * Register an AgentDID. In v0.1 we delegate to the registered
 * DIDProvider (registered by the host application at startup). Future versions may
 * register third-party DIDs (e.g., from a remote AIP registry).
 *
 * @param {string} agentType
 * @returns {object} AgentDIDRecord
 */
export function register(agentType) {
  return getDIDProvider().getDID(agentType);
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: resolve
// ──────────────────────────────────────────────────────────────────────────

/**
 * Resolve an AgentDID to its document. Caches results in memory for 5 seconds
 * per AIP §8.3. Resolution must complete within 5 seconds — local lookups
 * are essentially instant.
 *
 * @param {string} did
 * @returns {ResolutionResult}
 */
export function resolve(did) {
  if (!did || typeof did !== 'string') {
    return { found: false, document: null, reason: 'DID is required', errorCode: 'AIP_ERR_004' };
  }

  // Cache hit
  const cached = _cache.get(did);
  if (cached && Date.now() - cached.cachedAt < cached.ttlMs) {
    return { found: true, document: cached.record.document };
  }

  // Disk lookup
  const registry = loadRegistry();
  const record = registry.dids[did];
  if (!record) {
    return { found: false, document: null, reason: `DID not in local registry: ${did}`, errorCode: 'AIP_ERR_004' };
  }

  // Key rotation grace window check (§5.5)
  if (record.revokedAt) {
    const elapsed = Date.now() - new Date(record.revokedAt).getTime();
    if (elapsed > KEY_ROTATION_GRACE_MS) {
      return {
        found: false,
        document: null,
        reason: `DID key revoked and grace period elapsed for ${did}`,
        errorCode: 'AIP_ERR_017',
      };
    }
  }

  // Cache it
  _cache.set(did, { record, cachedAt: Date.now(), ttlMs: DEFAULT_TTL_MS });

  return { found: true, document: record.document };
}

/**
 * Force a cache entry for a known DID+document (e.g., received in a HANDSHAKE_OFFER).
 *
 * @param {string} did
 * @param {object} document
 * @param {number} [ttlMs=5000]
 */
export function cache(did, document, ttlMs = DEFAULT_TTL_MS) {
  _cache.set(did, { record: { document }, cachedAt: Date.now(), ttlMs });
}

/**
 * Invalidate the cache (e.g., after key rotation).
 *
 * @param {string} [did] - If provided, only this DID; else clear all.
 */
export function invalidateCache(did) {
  if (did) _cache.delete(did);
  else _cache.clear();
}

/**
 * Look up the agentType for a given DID. Used by verifyMessageEnvelope to
 * route signature verification to the right local key.
 *
 * @param {string} did
 * @returns {string|null}
 */
export function agentTypeForDid(did) {
  const registry = loadRegistry();
  return registry.dids[did]?.agentType ?? null;
}

// ──────────────────────────────────────────────────────────────────────────
// Trust cache (AIP §5.6)
// Used to track trust relationships between agents across sessions.
// ──────────────────────────────────────────────────────────────────────────

/** @type {Map<string, {trustedUntil: number, level: string}>} */
const _trustCache = new Map();

/**
 * Mark a peer DID as trusted at a given level for ttlSeconds.
 *
 * @param {string} fromDid  - The local agent's DID
 * @param {string} toDid    - The peer agent's DID
 * @param {string} level    - One of TRUST_LEVELS (VERIFIED|TRUSTED|PROVISIONAL|UNTRUSTED)
 * @param {number} ttlSeconds
 */
export function trustCache(fromDid, toDid, level, ttlSeconds) {
  const key = `${fromDid}|${toDid}`;
  _trustCache.set(key, {
    trustedUntil: Date.now() + ttlSeconds * 1000,
    level,
  });
}

/**
 * Check if a peer DID is currently trusted by the local agent.
 *
 * @param {string} fromDid
 * @param {string} toDid
 * @returns {{trusted: boolean, level: string|null}}
 */
export function isTrusted(fromDid, toDid) {
  const key = `${fromDid}|${toDid}`;
  const entry = _trustCache.get(key);
  if (!entry) return { trusted: false, level: null };
  if (Date.now() > entry.trustedUntil) {
    _trustCache.delete(key);
    return { trusted: false, level: null };
  }
  return { trusted: true, level: entry.level };
}

// Default export
export default {
  register,
  resolve,
  cache,
  invalidateCache,
  agentTypeForDid,
  trustCache,
  isTrusted,
};