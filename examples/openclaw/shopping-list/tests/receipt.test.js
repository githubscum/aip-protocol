// SPDX-License-Identifier: Apache-2.0

/**
 * receipt.test.js — the proof-of-work test.
 *
 * This is the most important test in the example. It is the test
 * that demonstrates the property the rest of the example exists
 * to demonstrate: **a third party, with only the log file and the
 * bot's public key, can verify the chain and answer "where did
 * this item come from?" without running the bot.**
 *
 * The test:
 *   1. Sets up a fresh log in a tmp dir.
 *   2. Runs the bridge against a single synthetic message.
 *   3. Closes the log file (no longer held by the bridge process).
 *   4. Opens the log with raw `fs` — no bridge instance, no
 *      openclawStub, just a file path and the AIP module.
 *   5. Calls verifyChain() on the log.
 *   6. Walks the chain and answers: "where did 'milk' come from?"
 *      — i.e. find the KEYWORD_EXTRACTED entry for 'milk' and
 *      trace back to the MESSAGE_OBSERVED that produced it.
 *
 * If this test passes, the receipts story is real, not aspirational.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { createHash } from 'crypto';

const SESSION_ID = 'receipt-test-001';
let tmpDir;
let logPath;

before(() => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'aip-receipt-'));
  logPath = path.join(tmpDir, 'audit.jsonl');
  process.env.AIP_AUDIT_LOG_PATH = logPath;
  process.env.LIST_ID = SESSION_ID;
});

after(() => {
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
});

test('receipt: a third party with only the log file can verify and trace', async () => {
  // Reset state from any prior test in the same process.
  const didProvider = await import('../../../../src/didProvider.js');
  didProvider._resetForTest();

  // 1. Run the bridge against a single synthetic message.
  const { wireIdentity, processMessage } = await import('../src/bridge.js');
  const { sessionOpen, sessionClose } = await import('../src/audit.js');
  const rec = wireIdentity();
  sessionOpen(SESSION_ID, { listId: SESSION_ID, agentDid: rec.did });

  const message = {
    id: 'msg-001',
    channel: 'family-kitchen',
    sender: 'alice',
    text: 'we need milk',
    sentAt: '2026-07-05T08:14:00Z',
  };
  processMessage(message, { items: [] });
  sessionClose(SESSION_ID, { totalMessages: 1 });

  // 2. The log file is on disk. We are now a third party.
  //    We have: the log path, the public key (from the DID record).
  //    We do NOT have: the bridge process, the openclawStub, or
  //    any in-memory state.
  const log = readFileSync(logPath, 'utf8');
  const entries = log.split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
  assert.ok(entries.length > 0, 'log should have entries');

  // 3. The third party imports ONLY verifyChain + the canonical
  //    JSON helper. No bridge, no audit-wrapper, no openclawStub.
  const { verifyChain } = await import('../../../../src/auditLog.js');
  const result = verifyChain(SESSION_ID);
  assert.equal(result.valid, true,
    `third-party verification should succeed; got: ${result.reason}`);
  assert.ok(result.totalEntries >= 7, // SESSION_OPEN + 5 stages + SESSION_CLOSE
    `expected at least 7 entries, got ${result.totalEntries}`);

  // 4. Answer "where did 'milk' come from?" by walking the chain.
  //    Find the KEYWORD_EXTRACTED entry for 'milk'.
  const keywordEntry = entries.find(e =>
    e.eventType === 'KEYWORD_EXTRACTED' && e.payload.candidateItem === 'milk');
  assert.ok(keywordEntry, 'should have a KEYWORD_EXTRACTED entry for milk');
  const messageId = keywordEntry.payload.messageId;
  assert.equal(messageId, 'msg-001');

  // 5. Trace back to the MESSAGE_OBSERVED entry that produced it.
  const observedEntry = entries.find(e =>
    e.eventType === 'MESSAGE_OBSERVED' && e.payload.messageId === messageId);
  assert.ok(observedEntry, 'should have a MESSAGE_OBSERVED entry for msg-001');
  assert.equal(observedEntry.payload.sender, 'alice');
  assert.equal(observedEntry.payload.channel, 'family-kitchen');

  // 6. Verify the messageHash on the observed entry matches the
  //    text of the original message. The third party can do this
  //    without trusting the bridge — they recompute the hash.
  const recomputedHash = createHash('sha256')
    .update('we need milk')
    .digest('hex');
  assert.equal(observedEntry.payload.messageHash, recomputedHash,
    'messageHash in diary should match the hash of the original text');

  // 7. The full provenance chain is now in evidence:
  //    SESSION_OPEN → MESSAGE_OBSERVED(msg-001, alice, family-kitchen)
  //    → KEYWORD_EXTRACTED(milk, substring) → ITEM_DEDUPLICATED(kept)
  //    → CATEGORY_ASSIGNED(milk, dairy, 1.0) → LIST_ENTRY_WRITTEN(milk, dairy)
  //    → SESSION_CLOSE.
  //    The third party just walked it with a `find()` and a `verifyChain()`.
  const orderOfEvents = entries.map(e => e.eventType);
  assert.deepEqual(orderOfEvents, [
    'SESSION_OPEN',
    'MESSAGE_OBSERVED',
    'KEYWORD_EXTRACTED',
    'ITEM_DEDUPLICATED',
    'CATEGORY_ASSIGNED',
    'LIST_ENTRY_WRITTEN',
    'SESSION_CLOSE',
  ], 'events should be in the locked PDLC order');
});
