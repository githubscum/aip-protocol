// SPDX-License-Identifier: Apache-2.0

/**
 * @file audit.js
 * @description Thin wrapper around writeAuditEntry from @aip-protocol/aip.
 *
 * The wrapper is the *only* place in the example that constructs an
 * audit entry. Every state-changing path in the bridge goes through
 * one of the five functions below. This makes the audit surface
 * grep-able: a reviewer can answer "what entries does the bridge
 * emit?" by reading this file.
 *
 * The five functions correspond to the five event types in the
 * locked PDLC schema:
 *
 *   messageObserved → keywordExtracted → itemDeduplicated →
 *   categoryAssigned → listEntryWritten
 *
 * Plus sessionOpen and sessionClose for the session boundary.
 */

import { writeAuditEntry } from '../../../../src/auditLog.js';

const ACTOR = 'EXECUTOR';

/**
 * Open a session for a list. Emits the genesis entry
 * (previousHash: null) per spec §10.2.
 */
export function sessionOpen(sessionId, payload = {}) {
  return writeAuditEntry({
    sessionId,
    eventType: 'SESSION_OPEN',
    actorAgentType: ACTOR,
    summary: `${sessionId} opened`,
    payload,
  });
}

/**
 * Close a session. Emits a terminal entry chained to the prior
 * entry's hash.
 */
export function sessionClose(sessionId, payload = {}) {
  return writeAuditEntry({
    sessionId,
    eventType: 'SESSION_CLOSE',
    actorAgentType: ACTOR,
    summary: `${sessionId} closed`,
    payload,
  });
}

export function messageObserved(sessionId, messageId, payload) {
  return writeAuditEntry({
    sessionId,
    eventType: 'MESSAGE_OBSERVED',
    actorAgentType: ACTOR,
    summary: `observed ${messageId} from ${payload.sender} in ${payload.channel}`,
    payload: { messageId, ...payload },
  });
}

export function keywordExtracted(sessionId, messageId, candidateItem, matchKind, extractorVersion) {
  return writeAuditEntry({
    sessionId,
    eventType: 'KEYWORD_EXTRACTED',
    actorAgentType: ACTOR,
    summary: `extracted '${candidateItem}' from ${messageId}`,
    payload: { messageId, candidateItem, matchKind, extractorVersion },
  });
}

export function itemDeduplicated(sessionId, messageId, candidateItem, decision) {
  const { action, mergedWith, dedupRuleVersion, reason } = decision;
  return writeAuditEntry({
    sessionId,
    eventType: 'ITEM_DEDUPLICATED',
    actorAgentType: ACTOR,
    summary: action === 'kept'
      ? `'${candidateItem}' is new`
      : action === 'merged'
        ? `'${candidateItem}' merged into '${mergedWith}'`
        : `'${candidateItem}' dropped (duplicate of '${mergedWith}')`,
    payload: { messageId, candidateItem, action, mergedWith, dedupRuleVersion, reason },
  });
}

export function categoryAssigned(sessionId, messageId, item, category, confidence, classifierVersion) {
  return writeAuditEntry({
    sessionId,
    eventType: 'CATEGORY_ASSIGNED',
    actorAgentType: ACTOR,
    summary: `'${item}' -> ${category} (conf ${confidence.toFixed(1)})`,
    payload: { messageId, item, category, confidence, classifierVersion },
  });
}

export function listEntryWritten(sessionId, messageId, item, category, listRowHash) {
  return writeAuditEntry({
    sessionId,
    eventType: 'LIST_ENTRY_WRITTEN',
    actorAgentType: ACTOR,
    summary: `wrote row for '${item}'`,
    payload: { messageId, item, category, listRowHash },
  });
}

export default {
  sessionOpen,
  sessionClose,
  messageObserved,
  keywordExtracted,
  itemDeduplicated,
  categoryAssigned,
  listEntryWritten,
};
