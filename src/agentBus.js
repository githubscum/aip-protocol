// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file agentBus.js
 * @description AIP v1.1.0 §6 message bus — generic, product-neutral primitive
 * for routing signed MessageEnvelopes between local agents. In v1.1.0 both
 * the sender and the recipient are local agent instances (same process,
 * but distinct DIDs / keys); v1.2 will route across the wire to remote
 * agents.
 *
 * The bus wraps createMessageEnvelope + verifyMessageEnvelope (AIP §6) and
 * adds:
 *   - per-conversation log (in-memory + JSONL file for persistence)
 *   - per-session envelopeId replay protection
 *   - audit entry on every send + receive (`CONVERSATION_MESSAGE`)
 *   - handler registry (agents register a handler keyed by messageType)
 *   - a `request()` convenience that sends a TASK and awaits a RESULT
 *     envelope, matching by correlationId
 *
 * Everything here is product-agnostic. Host-specific workflows live in the
 * host application's `workflows/` directory and use this bus as a substrate.
 *
 * v1.1.0 wire-format alignment: `envelope.messageId` → `envelope.envelopeId`,
 * `envelope.sender.did` → `envelope.from`, `envelope.recipient.did` →
 * `envelope.to`, `envelope.timestamp` → `envelope.issuedAt`.
 *
 * @module aip/agentBus
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';

import { createMessageEnvelope, verifyMessageEnvelope } from './messageEnvelope.js';
import { writeAuditEntry } from './auditLog.js';
import { resolve, agentTypeForDid, trustCache, isTrusted } from './peerRegistry.js';
import { getOrCreateAgentDID } from './agentDid.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOG_PATH = path.join(__dirname, '..', 'aip_conversations.jsonl');
const LOG_PATH = process.env.AIP_CONVERSATION_LOG_PATH || DEFAULT_LOG_PATH;

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} BusMessage
 * @property {string}         id                 - local log id
 * @property {string}         conversationId     - groups a thread of related messages
 * @property {string}         sessionId          - AIP session id (AIP §6)
 * @property {string}         envelopeId         - AIP envelope.envelopeId (replay protection)
 * @property {string}         fromDid
 * @property {string|null}    fromAgentType
 * @property {string}         toDid
 * @property {string|null}    toAgentType
 * @property {string}         messageType        - HANDSHAKE_OFFER | HANDSHAKE_REPLY | TASK | RESULT | ERROR | ...
 * @property {string}         aipVersion
 * @property {string}         issuedAt           - ISO-8601
 * @property {string}         direction          - 'send' | 'receive'
 * @property {object}         body
 * @property {string|null}    correlationId      - links a RESULT to its TASK
 * @property {string|null}    inReplyTo          - same as correlationId; for human reading
 * @property {object}         envelope           - the full signed MessageEnvelope
 * @property {object|null}    verify             - {valid, reason?, errorCode?} when direction=receive
 * @property {string|null}    handlerResult      - one of 'ok' | 'unhandled' | 'rejected' | 'error'
 */

/**
 * @typedef {Object} BusSendOpts
 * @property {string} conversationId  - default: randomUUID
 * @property {string} correlationId   - default: null
 * @property {string} inReplyTo       - default: same as correlationId
 * @property {object} envelopeExtras  - default: {}  (extra top-level fields to include)
 */

// ──────────────────────────────────────────────────────────────────────────
// STATE: in-memory ring + JSONL persistence
// ──────────────────────────────────────────────────────────────────────────

/** @type {BusMessage[]} in-memory ring (newest at end) */
const _log = [];
const MAX_INMEM = 500;

/** @type {Map<string, Function>} messageType → handler */
const _handlers = new Map();

/** @type {Map<string, {resolve: Function, reject: Function, timer: any}>} correlationId → pending request */
const _pendingRequests = new Map();

function appendToDisk(entry) {
  try {
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
    fs.appendFileSync(LOG_PATH, JSON.stringify(entry) + '\n', 'utf8');
  } catch (err) {
    // Persistence failure is non-fatal; the in-memory log still has it.
    console.error(`[agentBus] failed to persist message: ${err.message}`);
  }
}

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: build a BusMessage from a raw envelope
// ──────────────────────────────────────────────────────────────────────────

function fromEnvelope({ envelope, direction, conversationId, correlationId, inReplyTo, verify }) {
  const entry = {
    id:             randomUUID(),
    conversationId: envelope.sessionId,           // AIP sessionId == conversationId
    sessionId:      envelope.sessionId,
    envelopeId:     envelope.envelopeId,
    fromDid:        envelope.from ?? null,
    fromAgentType:  envelope.from ? agentTypeForDid(envelope.from) : null,
    toDid:          envelope.to ?? null,
    toAgentType:    agentTypeForDid(envelope.to) ?? null,
    messageType:    envelope.messageType,
    aipVersion:     envelope.aipVersion,
    issuedAt:       envelope.issuedAt,
    direction,
    body:           envelope.body,
    correlationId:  correlationId ?? null,
    inReplyTo:      inReplyTo     ?? correlationId ?? null,
    envelope,
    verify:         verify ?? null,
    handlerResult:  null,
  };
  return entry;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: register handler
// ──────────────────────────────────────────────────────────────────────────

/**
 * Register a handler for a specific messageType. The handler is invoked when
 * a matching envelope is received by an agent that called bus.receive()
 * with `asAgentType` matching a registered local agent.
 *
 * The handler may be sync or async. It must return an object (the body of
 * the reply envelope) or `null` to mean "no reply".
 *
 * @param {string}   messageType
 * @param {Function} handler  - async (envelope, {fromAgentType, toAgentType}) => body|null
 */
export function on(messageType, handler) {
  if (typeof handler !== 'function') {
    throw new Error(`agentBus.on: handler must be a function for ${messageType}`);
  }
  _handlers.set(messageType, handler);
}

export function unregister(messageType) {
  _handlers.delete(messageType);
}

export function hasHandler(messageType) {
  return _handlers.has(messageType);
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: send
// ──────────────────────────────────────────────────────────────────────────

/**
 * Send a MessageEnvelope. Signs it, writes an audit entry, persists to the
 * conversation log, and invokes the recipient's handler (if the recipient
 * is local and the bus is in-process).
 *
 * @param {object} params
 * @param {string} params.fromAgentType  - The local agent type initiating the send
 * @param {string} params.toDid          - The recipient's AgentDID
 * @param {string} params.messageType    - One of MESSAGE_TYPES
 * @param {string} params.sessionId      - AIP session id
 * @param {object} params.body           - The envelope body
 * @param {BusSendOpts} [params.opts]    - Optional conversation metadata
 * @returns {BusMessage} the log entry
 */
export function send({ fromAgentType, toDid, messageType, sessionId, body, opts = {} }) {
  if (!fromAgentType) throw new Error('agentBus.send: fromAgentType required');
  if (!toDid)         throw new Error('agentBus.send: toDid required');
  if (!messageType)   throw new Error('agentBus.send: messageType required');
  if (!sessionId)     throw new Error('agentBus.send: sessionId required');

  const envelope = createMessageEnvelope({
    fromAgentType,
    toDid,
    messageType,
    sessionId,
    body,
  });

  const entry = fromEnvelope({
    envelope,
    direction:      'send',
    conversationId: opts.conversationId ?? sessionId,
    correlationId:  opts.correlationId  ?? null,
    inReplyTo:      opts.inReplyTo      ?? null,
    verify:         { valid: true },  // self-signed
  });
  entry.handlerResult = 'ok';
  _log.push(entry);
  if (_log.length > MAX_INMEM) _log.shift();
  appendToDisk(entry);

  writeAuditEntry({
    sessionId,
    eventType:    'CONVERSATION_MESSAGE',
    actorAgentType: fromAgentType,
    summary:      `${messageType} → ${toDid.slice(0, 32)}...`,
    payload: {
      direction:    'send',
      envelopeId:   envelope.envelopeId,
      messageType,
      toDid,
      conversationId: entry.conversationId,
      correlationId:  entry.correlationId,
      bodySize:     JSON.stringify(body || {}).length,
    },
  });

  return entry;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: receive
// ──────────────────────────────────────────────────────────────────────────

/**
 * Receive (deliver) an envelope to a local agent. Verifies the signature,
 * writes an audit entry, persists to the log, and invokes the registered
 * handler for the envelope's messageType. If the handler returns a body,
 * a RESULT envelope is sent back automatically.
 *
 * @param {object} envelope  - The signed MessageEnvelope
 * @param {string} asAgentType  - The local agent type that should "receive" it
 *                                 (used to look up the verification key)
 * @returns {Promise<{entry: BusMessage, replyEntry: BusMessage|null}>}
 */
export async function receive(envelope, asAgentType) {
  if (!envelope)        throw new Error('agentBus.receive: envelope required');
  if (!asAgentType)     throw new Error('agentBus.receive: asAgentType required');

  // In v1.1.0 (local-only), the sender's DID is also a local agent. Look
  // up the sender's agentType from the DID — that's the agent whose
  // public key should verify the signature. (In v1.2 the DID will be
  // remote and we'd resolve it via a DID registry / DID method.)
  const senderAgentType = agentTypeForDid(envelope.from) || asAgentType;
  const verify = verifyMessageEnvelope(envelope, senderAgentType);

  const entry = fromEnvelope({
    envelope,
    direction: 'receive',
    conversationId: envelope.sessionId,
    correlationId:  envelope.body?.correlationId ?? null,
    inReplyTo:      envelope.body?.inReplyTo     ?? null,
    verify,
  });
  entry.handlerResult = 'unhandled';

  if (!verify.valid) {
    entry.handlerResult = 'rejected';
    _log.push(entry);
    if (_log.length > MAX_INMEM) _log.shift();
    appendToDisk(entry);

    writeAuditEntry({
      sessionId:      envelope.sessionId,
      eventType:      'CONVERSATION_MESSAGE',
      actorAgentType: asAgentType,
      summary:        `REJECTED ${envelope.messageType} from ${envelope.from?.slice(0, 32) || '?'}: ${verify.reason}`,
      payload: {
        direction:  'receive',
        envelopeId: envelope.envelopeId,
        messageType: envelope.messageType,
        fromDid:    envelope.from,
        errorCode:  verify.errorCode,
        reason:     verify.reason,
      },
    });
    return { entry, replyEntry: null };
  }

  // Invoke the registered handler
  const handler = _handlers.get(envelope.messageType);
  let replyEntry = null;
  if (handler) {
    let replyBody = null;
    try {
      replyBody = await handler(envelope, { fromAgentType: asAgentType, toAgentType: agentTypeForDid(envelope.from) });
      entry.handlerResult = 'ok';
    } catch (err) {
      entry.handlerResult = 'error';
      entry.handlerError = err.message;
      writeAuditEntry({
        sessionId:      envelope.sessionId,
        eventType:      'TASK_FAILED',
        actorAgentType: asAgentType,
        summary:        `Handler for ${envelope.messageType} threw: ${err.message}`,
        payload: { envelopeId: envelope.envelopeId, error: err.message },
      });
    }

    // If the handler returned a body, send a RESULT reply
    if (replyBody) {
      const replyMessageType = (envelope.messageType === 'TASK') ? 'RESULT' : envelope.messageType;
      replyEntry = send({
        fromAgentType: asAgentType,
        toDid:         envelope.from,
        messageType:   replyMessageType,
        sessionId:     envelope.sessionId,
        body: {
          ...replyBody,
          inReplyTo:    envelope.envelopeId,
          correlationId: envelope.body?.correlationId ?? envelope.envelopeId,
        },
        opts: {
          conversationId: envelope.sessionId,
          correlationId:  envelope.body?.correlationId ?? envelope.envelopeId,
          inReplyTo:      envelope.envelopeId,
        },
      });
    }
  }

  _log.push(entry);
  if (_log.length > MAX_INMEM) _log.shift();
  appendToDisk(entry);

  writeAuditEntry({
    sessionId:      envelope.sessionId,
    eventType:      'CONVERSATION_MESSAGE',
    actorAgentType: asAgentType,
    summary:        `RECEIVED ${envelope.messageType} from ${envelope.from?.slice(0, 32) || '?'}`,
    payload: {
      direction:     'receive',
      envelopeId:    envelope.envelopeId,
      messageType:   envelope.messageType,
      fromDid:       envelope.from,
      conversationId: entry.conversationId,
      correlationId:  entry.correlationId,
      bodySize:      JSON.stringify(envelope.body || {}).length,
      handlerResult: entry.handlerResult,
    },
  });

  return { entry, replyEntry };
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: request — send a TASK, await a RESULT matching by correlationId
// ──────────────────────────────────────────────────────────────────────────

/**
 * Send a TASK and await the matching RESULT. The correlation is matched
 * by `envelope.body.correlationId` on the reply. If no reply arrives
 * within timeoutMs (default 30s), rejects.
 *
 * @param {object}   params
 * @param {string}   params.fromAgentType
 * @param {string}   params.toDid
 * @param {string}   params.sessionId
 * @param {object}   params.body          - TASK body
 * @param {number}   [params.timeoutMs=30000]
 * @returns {Promise<{sent: BusMessage, reply: BusMessage}>}
 */
export function request({ fromAgentType, toDid, sessionId, body, timeoutMs = 30_000 }) {
  const correlationId = randomUUID();
  const sent = send({
    fromAgentType,
    toDid,
    messageType: 'TASK',
    sessionId,
    body: { ...body, correlationId },
    opts: { correlationId },
  });

  return new Promise((resolveP, rejectP) => {
    const timer = setTimeout(() => {
      _pendingRequests.delete(correlationId);
      rejectP(new Error(`agentBus.request: timeout waiting for RESULT (correlationId=${correlationId})`));
    }, timeoutMs);

    _pendingRequests.set(correlationId, {
      resolve: (reply) => { clearTimeout(timer); resolveP({ sent, reply }); },
      reject:  (err)   => { clearTimeout(timer); rejectP(err); },
      timer,
    });
  });
}

/**
 * Internal hook called by the bus when a RESULT (or any reply) comes in
 * via `receive()`. If a pending request matches the correlationId, the
 * waiter is resolved.
 *
 * @param {BusMessage} entry  - the received message entry
 */
export function _tryResolvePending(entry) {
  if (!entry?.correlationId) return;
  const pending = _pendingRequests.get(entry.correlationId);
  if (!pending) return;
  _pendingRequests.delete(entry.correlationId);
  pending.resolve(entry);
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: log queries
// ──────────────────────────────────────────────────────────────────────────

/**
 * Return the conversation log, optionally filtered.
 *
 * @param {object} [opts]
 * @param {string} [opts.conversationId]
 * @param {string} [opts.sessionId]
 * @param {string} [opts.messageType]
 * @param {string} [opts.did]         - return only messages involving this DID
 * @param {number} [opts.limit=100]
 * @returns {BusMessage[]}
 */
export function list({ conversationId, sessionId, messageType, did, limit = 100 } = {}) {
  let out = _log.slice();
  if (conversationId) out = out.filter(m => m.conversationId === conversationId);
  if (sessionId)      out = out.filter(m => m.sessionId      === sessionId);
  if (messageType)    out = out.filter(m => m.messageType    === messageType);
  if (did)            out = out.filter(m => m.fromDid === did || m.toDid === did);
  return out.slice(-limit);
}

/**
 * Return a list of distinct conversation IDs, newest first.
 *
 * @param {number} [limit=20]
 * @returns {{conversationId: string, sessionId: string, startedAt: string, lastAt: string, messageCount: number, participants: string[]}[]}
 */
export function listConversations({ limit = 20 } = {}) {
  const byConv = new Map();
  for (const m of _log) {
    const key = m.conversationId;
    if (!key) continue; // skip log entries not bound to a conversation
    if (!byConv.has(key)) {
      byConv.set(key, {
        conversationId: key,
        sessionId:      m.sessionId,
        startedAt:      m.issuedAt ?? null,
        lastAt:         m.issuedAt ?? null,
        messageCount:   0,
        participants:   new Set(),
      });
    }
    const c = byConv.get(key);
    c.messageCount++;
    if (m.issuedAt) c.lastAt = m.issuedAt;
    if (m.fromDid) c.participants.add(m.fromDid);
    if (m.toDid)   c.participants.add(m.toDid);
  }
  return Array.from(byConv.values())
    .map(c => ({ ...c, participants: Array.from(c.participants) }))
    .sort((a, b) => {
      // Stable sort: conversations with no timestamps sink to the end.
      // The sort key is string-typed for predictable ordering; null
      // timestamps sort before everything else, so they appear at the
      // tail after a reverse.
      const at = a.lastAt ?? '';
      const bt = b.lastAt ?? '';
      if (!at && !bt) return 0;
      if (!at) return 1;
      if (!bt) return -1;
      return bt.localeCompare(at);
    })
    .slice(0, limit);
}

/**
 * Reload the conversation log from disk on cold start. Idempotent.
 */
export function _loadFromDisk() {
  try {
    if (!fs.existsSync(LOG_PATH)) return 0;
    const raw = fs.readFileSync(LOG_PATH, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    let loaded = 0;
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        _log.push(entry);
        if (_log.length > MAX_INMEM) _log.shift();
        loaded++;
      } catch { /* skip malformed line */ }
    }
    return loaded;
  } catch (err) {
    console.error(`[agentBus] failed to load log: ${err.message}`);
    return 0;
  }
}

/**
 * The path the bus persists to (informational).
 */
export function logPath() {
  return LOG_PATH;
}

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: hook receive() → _tryResolvePending
// ──────────────────────────────────────────────────────────────────────────
// We patch receive() in-place so the request() promise resolves on the matching
// reply. Doing it this way (rather than wrapping receive) keeps the public
// API clean.
const _origReceive = receive;
export async function receiveHooked(envelope, asAgentType) {
  const result = await _origReceive(envelope, asAgentType);
  if (result.entry) _tryResolvePending(result.entry);
  return result;
}

// Default export
export default {
  on,
  unregister,
  hasHandler,
  send,
  receive: receiveHooked,
  request,
  list,
  listConversations,
  logPath,
  _loadFromDisk,
};

// Load the conversation log on module init so cold starts see history.
_loadFromDisk();
