// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file auditLog.test.js
 * @description AIP v1.1.0 §10 Audit Model — wire-format conformance
 * tests for the v1.1.0 changes from v1.0.1:
 *   - entryId (was auditId)
 *   - actorAgentType (was actorDID)
 *   - issuedAt (was timestamp)
 *   - previousHash (was previousEntryHash)
 *   - aipVersion (new — "1.1.0")
 *   - first entry in session has previousHash = null per §10.2
 *   - hash chain is verifiable end-to-end
 *
 * Each case uses a unique sessionId so this test can run alongside
 * other tests that share the default `aip_audit.jsonl` file.
 *
 * Run:   npm test
 *
 * @module aip/auditLog.test
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { test, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { writeAuditEntry, verifyChain, listEntries } from '../src/auditLog.js';
import { AIP_VERSION, AUDIT_EVENT_TYPES } from '../src/constants.js';
import {
  getOrCreateAgentDID,
  sign as aipSign,
  verify as aipVerify,
} from '../src/agentDid.js';
import { setDIDProvider } from '../src/didProvider.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_PATH = path.join(__dirname, '..', 'aip_audit.jsonl');

// ──────────────────────────────────────────────────────────────────────────
// Setup
// ──────────────────────────────────────────────────────────────────────────

before(() => {
  setDIDProvider({
    getDID: (agentType) => getOrCreateAgentDID(agentType),
    sign:   (agentType, bytes) => aipSign(agentType, bytes),
    verify: (agentType, sig, bytes) => aipVerify(agentType, sig, bytes),
  });
  getOrCreateAgentDID('BUILDER');
  getOrCreateAgentDID('REVIEWER');
});

// Snapshot the audit log so the tamper test can restore on completion.
let _logSnapshot = null;
before(() => {
  try {
    _logSnapshot = fs.readFileSync(LOG_PATH, 'utf8');
  } catch {
    _logSnapshot = '';
  }
});
after(() => {
  // Restore the audit log to its pre-test state so we don't pollute
  // the package's real audit log.
  try { fs.unlinkSync(LOG_PATH); } catch { /* ignore */ }
  if (_logSnapshot != null) {
    fs.writeFileSync(LOG_PATH, _logSnapshot);
  }
});

// ──────────────────────────────────────────────────────────────────────────
// Case 1: first entry in session has previousHash = null per §10.2.
// ──────────────────────────────────────────────────────────────────────────

test('case 1: first entry in session — previousHash is null per §10.2', () => {
  const sessionId = 'audit-test-1';
  const entry = writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.SESSION_OPEN,
    actorAgentType:  'BUILDER',
    summary:         'test session open',
    payload:         { ok: true },
  });
  assert.equal(entry.previousHash, null,
    'first entry in session must have previousHash=null per §10.2');
  assert.ok(entry.entryId,     'entryId must be present (was auditId in v1.0.1)');
  assert.equal(entry.aipVersion, AIP_VERSION, 'aipVersion must be 1.1.0');
  assert.equal(entry.actorAgentType, 'BUILDER', 'actorAgentType must be set (was actorDID)');
  assert.ok(entry.issuedAt, 'issuedAt must be present (was timestamp in v1.0.1)');
  assert.ok(entry.signature, 'signature must be present');
  assert.ok(entry.entryHash, 'entryHash must be present');
  // v1.0.1 fields must NOT be present
  assert.equal(entry.auditId, undefined, 'v1.0.1 auditId must NOT be present');
  assert.equal(entry.actorDID, undefined, 'v1.0.1 actorDID must NOT be present');
  assert.equal(entry.timestamp, undefined, 'v1.0.1 timestamp must NOT be present');
  assert.equal(entry.previousEntryHash, undefined, 'v1.0.1 previousEntryHash must NOT be present');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 2: subsequent entry's previousHash matches the prior entry's
//          entryHash (SHA-256 chain).
// ──────────────────────────────────────────────────────────────────────────

test('case 2: subsequent entry chains to prior entry entryHash', () => {
  const sessionId = 'audit-test-2';
  // First entry
  const first = writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.SESSION_OPEN,
    actorAgentType:  'BUILDER',
    summary:         'session open',
  });
  // Second entry — previousHash must equal first.entryHash
  const second = writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.TASK_SUBMITTED,
    actorAgentType:  'BUILDER',
    summary:         'task submitted',
    payload:         { taskId: 't-1' },
  });
  assert.equal(second.previousHash, first.entryHash,
    'second entry previousHash must equal first entry entryHash');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 3: chain verification succeeds on a clean session.
// ──────────────────────────────────────────────────────────────────────────

test('case 3: verifyChain returns valid=true on a clean session', () => {
  const sessionId = 'audit-test-3';
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.SESSION_OPEN,
    actorAgentType:  'BUILDER',
    summary:         'open',
  });
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.TASK_SUBMITTED,
    actorAgentType:  'BUILDER',
    summary:         'submitted',
  });
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.SESSION_CLOSE,
    actorAgentType:  'BUILDER',
    summary:         'close',
  });
  const result = verifyChain(sessionId);
  assert.equal(result.valid, true, `expected valid, got ${result.reason}`);
  assert.equal(result.brokenAt, null);
  assert.equal(result.totalEntries, 3);
});

// ──────────────────────────────────────────────────────────────────────────
// Case 4: listEntries returns newest-first.
// ──────────────────────────────────────────────────────────────────────────

test('case 4: listEntries returns newest first', () => {
  const sessionId = 'audit-test-4';
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.SESSION_OPEN,
    actorAgentType:  'BUILDER',
    summary:         'open',
  });
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.TASK_SUBMITTED,
    actorAgentType:  'BUILDER',
    summary:         'submitted',
  });
  const entries = listEntries({ sessionId });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].eventType, AUDIT_EVENT_TYPES.TASK_SUBMITTED,
    'newest entry should be first');
  assert.equal(entries[1].eventType, AUDIT_EVENT_TYPES.SESSION_OPEN,
    'oldest entry should be last');
});

// ──────────────────────────────────────────────────────────────────────────
// Case 5: chain verification detects on-disk tampering.
//          We rewrite one of our session's entries to a different
//          summary; verifyChain must reject the chain.
// ──────────────────────────────────────────────────────────────────────────

test('case 5: verifyChain detects a tampered entry body', () => {
  const sessionId = 'audit-test-5';
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.SESSION_OPEN,
    actorAgentType:  'BUILDER',
    summary:         'open',
  });
  writeAuditEntry({
    sessionId,
    eventType:       AUDIT_EVENT_TYPES.TASK_SUBMITTED,
    actorAgentType:  'BUILDER',
    summary:         'submitted-original',
  });

  // Read the audit log, find this session's two entries, and rewrite
  // the second one's summary to a different value. The signature no
  // longer matches the canonical body, and the next entry's
  // previousHash no longer matches the tampered entry's entryHash.
  const raw = fs.readFileSync(LOG_PATH, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  const sessionLines = lines
    .map((l, i) => ({ l, i, parsed: JSON.parse(l) }))
    .filter(o => o.parsed.sessionId === sessionId);
  // Tamper the second entry
  const target = sessionLines[1];
  target.parsed.summary = 'TAMPERED';
  lines[target.i] = JSON.stringify(target.parsed);
  fs.writeFileSync(LOG_PATH, lines.join('\n') + '\n');

  const result = verifyChain(sessionId);
  assert.equal(result.valid, false, 'tampered chain must be detected');
  assert.notEqual(result.brokenAt, null, 'brokenAt must be set');
  // Reason should mention signature, hash, or entry body mismatch
  assert.ok(result.reason, 'reason must be present');
});
