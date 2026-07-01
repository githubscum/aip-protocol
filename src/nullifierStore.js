// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file nullifierStore.js
 * @description AIP §5.3.5 single-use enforcement for use-once principal
 * attestations. The nullifier is deterministic per
 * (principal_id_hash, epoch), so recording it once prevents replay
 * within the same epoch. The store persists to JSON across restarts;
 * nullifier retention is bounded by `MIN_EPOCH` (entries with
 * epoch < MIN_EPOCH can be pruned).
 *
 * AIP §5.3.5: "Nullifier retention period MUST be ≥ the attestation
 * epoch duration." So we keep at least the last `RETENTION_EPOCHS`
 * epochs' worth of entries (default 100).
 *
 * Race-condition note: in a multi-verifier deployment this would need
 * a proper DB. The prototype uses synchronous JSON I/O; a single
 * host process has one verifier, so concurrent races within a single process do not occur.
 *
 * @module aip/nullifierStore
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PATH = path.join(__dirname, '..', 'aip_nullifiers.json');
const PATH = process.env.AIP_NULLIFIER_STORE_PATH || DEFAULT_PATH;

/** Default retention — keep at least this many epochs of history. */
export const RETENTION_EPOCHS = parseInt(process.env.AIP_NULLIFIER_RETENTION_EPOCHS || '100', 10);

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: load / save
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} NullifierEntry
 * @property {string} nullifier      - hex string
 * @property {number} epoch          - the attestation epoch
 * @property {string} recordedAt     - ISO-8601
 * @property {string} issuerDid      - the issuer's AgentDID
 * @property {string} principalIdHash - hex string
 */

/** @returns {{ entries: NullifierEntry[], savedAt: string|null, schemaVersion: number }} */
function loadAll() {
  try {
    const raw = fs.readFileSync(PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.entries)) {
      return { entries: [], savedAt: null, schemaVersion: 1 };
    }
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { entries: [], savedAt: null, schemaVersion: 1 };
    }
    // Don't crash the verifier on a corrupted store — log and start fresh.
    console.error(`[nullifierStore] Failed to load ${PATH}: ${err.message}`);
    return { entries: [], savedAt: null, schemaVersion: 1 };
  }
}

function saveAll(state) {
  const dir = path.dirname(PATH);
  fs.mkdirSync(dir, { recursive: true });
  const payload = { ...state, savedAt: new Date().toISOString() };
  fs.writeFileSync(PATH, JSON.stringify(payload, null, 2), 'utf8');
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ──────────────────────────────────────────────────────────────────────────

/**
 * Check whether a nullifier has been seen by this verifier.
 * @param {string} nullifier
 * @returns {boolean}
 */
export function hasSeen(nullifier) {
  if (!nullifier || typeof nullifier !== 'string') return false;
  const { entries } = loadAll();
  return entries.some(e => e.nullifier === nullifier);
}

/**
 * Record a nullifier. Throws if the nullifier is already in the store
 * (AIP §5.3.5 single-use enforcement).
 *
 * @param {object} params
 * @param {string} params.nullifier
 * @param {number} params.epoch
 * @param {string} params.issuerDid
 * @param {string} params.principalIdHash
 * @returns {NullifierEntry}
 */
export function record({ nullifier, epoch, issuerDid, principalIdHash }) {
  if (!nullifier)        throw new Error('nullifier required');
  if (epoch == null)     throw new Error('epoch required');
  if (!issuerDid)        throw new Error('issuerDid required');
  if (!principalIdHash)  throw new Error('principalIdHash required');

  const state = loadAll();
  if (state.entries.some(e => e.nullifier === nullifier)) {
    const err = new Error(`Nullifier already recorded: ${nullifier.slice(0, 16)}...`);
    err.code = 'AIP_ERR_030';
    err.name = 'ATTESTATION_NULLIFIER_REUSED';
    throw err;
  }

  const entry = {
    nullifier,
    epoch,
    recordedAt:    new Date().toISOString(),
    issuerDid,
    principalIdHash,
  };
  state.entries.push(entry);
  saveAll(state);
  return entry;
}

/**
 * Prune entries older than the retention window. Returns the count pruned.
 *
 * @param {number} [minEpoch] - The minimum epoch to retain. If omitted,
 *   computed as (current max epoch) - RETENTION_EPOCHS.
 * @returns {{ pruned: number, retained: number, minEpoch: number }}
 */
export function pruneOlderThan(minEpoch) {
  const state = loadAll();
  if (state.entries.length === 0) {
    return { pruned: 0, retained: 0, minEpoch: minEpoch ?? 0 };
  }
  const maxEpoch = state.entries.reduce((m, e) => Math.max(m, e.epoch), 0);
  const cutoff = minEpoch != null ? minEpoch : Math.max(0, maxEpoch - RETENTION_EPOCHS);
  const before = state.entries.length;
  state.entries = state.entries.filter(e => e.epoch >= cutoff);
  saveAll(state);
  return { pruned: before - state.entries.length, retained: state.entries.length, minEpoch: cutoff };
}

/**
 * List all recorded nullifiers (or filter by epoch range).
 *
 * @param {object} [opts]
 * @param {number} [opts.sinceEpoch] - include only entries with epoch >= sinceEpoch
 * @returns {NullifierEntry[]}
 */
export function list({ sinceEpoch } = {}) {
  const { entries } = loadAll();
  if (sinceEpoch == null) return entries.slice();
  return entries.filter(e => e.epoch >= sinceEpoch);
}

/**
 * Reset the store (admin operation). Returns the count of entries removed.
 * @returns {{ removed: number }}
 */
export function reset() {
  const state = loadAll();
  const removed = state.entries.length;
  saveAll({ entries: [], savedAt: null, schemaVersion: 1 });
  return { removed };
}

/**
 * The path the store writes to (informational).
 * @returns {string}
 */
export function storePath() {
  return PATH;
}

export default {
  hasSeen,
  record,
  pruneOlderThan,
  list,
  reset,
  storePath,
  RETENTION_EPOCHS,
};
