// SPDX-License-Identifier: Apache-2.0

/**
 * auditChain.test.js — chain integrity end-to-end.
 *
 * Runs the bridge against the full fixture, then asks AIP's
 * verifyChain() to walk the chain. After that, tampers with one
 * entry's signature and confirms verifyChain now returns invalid.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

const SESSION_ID = 'audit-chain-test-001';
let tmpDir;
let logPath;

before(() => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'aip-shopping-'));
  logPath = path.join(tmpDir, 'audit.jsonl');
  process.env.AIP_AUDIT_LOG_PATH = logPath;
  process.env.LIST_ID = SESSION_ID;
});

after(() => {
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
});

test('audit chain: full fixture run yields a valid chain', async () => {
  // Late import so the env vars above are set before the audit
  // module reads AIP_AUDIT_LOG_PATH at module load.
  const { runDemo } = await import('../src/bridge.js');
  const { verifyChain, listEntries } = await import('../../../../src/auditLog.js');

  // Reset identity / chain state from any prior test in the same
  // process. The module-level _latestPerSession map is rebuilt by
  // the next verifyChain call.
  const { _resetForTest: resetDID } = await import('../../../../src/didProvider.js');
  resetDID();

  // We don't want runDemo's full console output; we just want the
  // chain populated. Re-implement the minimum to avoid noisy stdout:
  const { wireIdentity, processMessage } = await import('../src/bridge.js');
  const { sessionOpen, sessionClose } = await import('../src/audit.js');
  const rec = wireIdentity();
  sessionOpen(SESSION_ID, { listId: SESSION_ID, agentDid: rec.did });
  const fixture = JSON.parse(readFileSync(
    new URL('../fixtures/messages.json', import.meta.url), 'utf8'
  ));
  const listState = { items: [] };
  for (const m of fixture) processMessage(m, listState);
  sessionClose(SESSION_ID, { totalMessages: fixture.length });

  const result = verifyChain(SESSION_ID);
  assert.equal(result.valid, true, `chain should be valid: ${result.reason}`);
  assert.ok(result.totalEntries > 20, `should have many entries, got ${result.totalEntries}`);
});

test('audit chain: tampered entry is detected', async () => {
  const { verifyChain } = await import('../../../../src/auditLog.js');

  // Read the log, mutate one byte of one signature, write it back.
  const lines = readFileSync(logPath, 'utf8').split('\n').filter(l => l.trim());
  assert.ok(lines.length > 5);
  // Pick an entry that is NOT the first (changing the first entry's
  // signature invalidates it; changing a later one is more realistic).
  const target = lines[5];
  const entry = JSON.parse(target);
  // Flip one character of the signature (preserves length).
  const sig = entry.signature;
  const flipped = sig[0] === 'A' ? 'B' + sig.slice(1) : 'A' + sig.slice(1);
  entry.signature = flipped;
  lines[5] = JSON.stringify(entry);
  writeFileSync(logPath, lines.join('\n') + '\n', 'utf8');

  const result = verifyChain(SESSION_ID);
  assert.equal(result.valid, false, 'tampered chain should be invalid');
  assert.ok(result.reason && result.reason.toLowerCase().includes('signature'),
    `reason should mention signature, got: ${result.reason}`);
});
