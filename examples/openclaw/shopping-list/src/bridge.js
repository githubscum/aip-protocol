// SPDX-License-Identifier: Apache-2.0

/**
 * @file bridge.js
 * @description The single process that owns the bot's key, watches
 * the chat fixture, runs the three-stage pipeline (extract → dedup →
 * categorize) per message, and writes the five audit entries per
 * message via the audit wrapper.
 *
 * Also handles SIGINT to emit a SESSION_CLOSE entry.
 *
 * Run modes:
 *   node src/bridge.js            # process the fixture and exit
 *   node src/bridge.js --demo     # process the fixture and print
 *                                  a human-readable transcript
 *
 * The audit log path is taken from AIP_AUDIT_LOG_PATH. If unset,
 * the bridge writes to the AIP module's default path.
 */

import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateKeyPairSync } from 'crypto';

import { setDIDProvider, getDIDProvider } from '../../../../src/didProvider.js';
import { getOrCreateAgentDID } from '../../../../src/agentDid.js';
import { verifyChain, listEntries } from '../../../../src/auditLog.js';
import * as agentDid from '../../../../src/agentDid.js';

import { extract, detectDrop } from './extractor.js';
import { dedupe } from './dedup.js';
import { categorize } from './categorizer.js';
import {
  sessionOpen, sessionClose,
  messageObserved, keywordExtracted, itemDeduplicated,
  categoryAssigned, listEntryWritten,
} from './audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(__dirname, '..', 'fixtures', 'messages.json');
const ACTOR = 'EXECUTOR';
const SESSION_ID = process.env.LIST_ID || 'list-001';

let _record = null;

/**
 * Wire a fresh DIDProvider. We mint a long-lived Ed25519 key for
 * the bot at boot and store it in-process. The example is single-
 * run, so persistence is not needed; the key is regenerated on
 * each run, which is honest about the demo nature.
 */
export function wireIdentity() {
  if (_record) return _record;
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });

  setDIDProvider({
    getDID: (agentType) => {
      if (agentType !== ACTOR) {
        throw new Error(`bridge: unknown agentType ${agentType}`);
      }
      if (!_record) {
        _record = getOrCreateAgentDID(ACTOR, { privateKeyPem, publicKeyPem });
      }
      return _record;
    },
    sign: (agentType, payloadBytes) => agentDid.sign(agentType, payloadBytes),
    verify: (agentType, sig, payloadBytes) => agentDid.verify(agentType, sig, payloadBytes),
  });
  return getDIDProvider().getDID(ACTOR);
}

/**
 * Process a single message. Returns a per-message summary that
 * the demo transcript can print.
 */
export function processMessage(message, listState, sessionId = SESSION_ID) {
  const { id: messageId, channel, sender, text } = message;
  const messageHash = createHash('sha256').update(text).digest('hex');

  // 1. observed
  messageObserved(sessionId, messageId, {
    channel, sender, messageHash, observedAt: new Date().toISOString(),
  });

  // 2. is this a drop?
  const drop = detectDrop(text);
  if (drop) {
    return { messageId, action: 'dropped', candidate: drop, reason: 'drop-pattern' };
  }

  // 3. extract
  const candidates = extract(text);
  const extracted = [];
  for (const c of candidates) {
    keywordExtracted(sessionId, messageId, c.item, c.matchKind, c.extractorVersion);
    // 4. dedup
    const decision = dedupe(c.item, listState.items);
    itemDeduplicated(sessionId, messageId, c.item, decision);

    if (decision.action === 'kept' || decision.action === 'merged') {
      const canonical = decision.action === 'merged' ? decision.mergedWith : c.item;
      // 5. categorize
      const { category, confidence, classifierVersion } = categorize(canonical);
      categoryAssigned(sessionId, messageId, canonical, category, confidence, classifierVersion);
      // 6. write list row
      const row = { item: canonical, category, confidence };
      const listRowHash = createHash('sha256').update(JSON.stringify(row)).digest('hex');
      listEntryWritten(sessionId, messageId, canonical, category, listRowHash);
      if (decision.action === 'kept') {
        listState.items.push(c.item);
      }
      extracted.push({ item: canonical, category, decision: decision.action });
    } else {
      extracted.push({ item: c.item, decision: 'dropped' });
    }
  }

  return { messageId, action: 'processed', candidates: extracted };
}

export function runDemo() {
  const rec = wireIdentity();

  console.log(`# shopping-list demo — bot did: ${rec.did}`);
  console.log(`# audit log: ${process.env.AIP_AUDIT_LOG_PATH || '(default ./aip_audit.jsonl)'}`);
  console.log(`# session:   ${SESSION_ID}\n`);

  sessionOpen(SESSION_ID, { listId: SESSION_ID, agentDid: rec.did });

  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const listState = { items: [] };

  for (const message of fixture) {
    const result = processMessage(message, listState);
    const out = result.action === 'dropped'
      ? `  - ${result.messageId}: drop '${result.candidate}'`
      : `  - ${result.messageId}: ${(result.candidates || []).map(c =>
          `${c.item}${c.decision !== 'kept' ? ` (${c.decision})` : ''} -> ${c.category || 'n/a'}`
        ).join('; ') || '(no candidates)'}`;
    console.log(out);
  }

  sessionClose(SESSION_ID, { totalMessages: fixture.length, finalListSize: listState.items.length });

  const result = verifyChain(SESSION_ID);
  console.log(`\n# verifyChain(${SESSION_ID}): valid=${result.valid}, totalEntries=${result.totalEntries}`);

  console.log(`# final list (${listState.items.length} items):`);
  for (const item of listState.items) {
    const { category } = categorize(item);
    console.log(`    - ${item} -> ${category}`);
  }

  const entries = listEntries({ sessionId: SESSION_ID, limit: 1000 }).reverse();
  console.log(`\n# diary (${entries.length} entries, oldest first):`);
  for (const e of entries) {
    console.log(`  ${e.issuedAt}  ${e.eventType.padEnd(22)}  ${e.summary}`);
  }

  if (!result.valid) {
    console.error(`\n# CHAIN BROKEN: ${result.reason}`);
    process.exit(1);
  }
}

const isMain = import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`;
if (isMain) {
  process.on('SIGINT', () => {
    try { sessionClose(SESSION_ID, { reason: 'SIGINT' }); } catch {}
    process.exit(0);
  });
  try {
    runDemo();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

export default { wireIdentity, processMessage, runDemo };
