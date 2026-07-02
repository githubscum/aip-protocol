// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file taskEnvelope.js
 * @description AIP v1.1.0 §7 TaskEnvelope — the typed task delegation body.
 *
 * v1.1.0: callbackEndpoint is no longer read from
 * `process.env.AIP_CALLBACK_ENDPOINT`. The AIP module is
 * product-neutral and does not read host-prefixed env vars. Hosts
 * pass the callback endpoint explicitly via the params object.
 *
 * @module aip/taskEnvelope
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { randomUUID } from 'crypto';
import { createMessageEnvelope } from './messageEnvelope.js';
import { MESSAGE_TYPES, TASK_TYPES } from './constants.js';

/**
 * @typedef {Object} TaskEnvelopeBody
 * @property {string}   taskId
 * @property {string}   taskType       One of TASK_TYPES
 * @property {object}   payload
 * @property {string}   callbackEndpoint
 * @property {number}   timeoutSeconds
 * @property {number}   confidenceThreshold  0.0 - 1.0
 * @property {boolean}  requiresHumanApproval
 * @property {Array<{delegatorDID: string, taskId: string}>} delegationChain
 * @property {string}   idempotencyKey
 * @property {object}   [privacy]      Optional: { dataClass, consentScope }
 */

/**
 * Build an AIP TaskEnvelope body (without envelope wrapper).
 *
 * @param {object} params
 * @param {string} params.taskType        One of TASK_TYPES
 * @param {object} params.payload         Task-type-specific payload
 * @param {object} [params.privacy]       { dataClass, consentScope }
 * @param {number} [params.timeoutSeconds=300]
 * @param {number} [params.confidenceThreshold=0.72]
 * @param {boolean} [params.requiresHumanApproval=false]
 * @param {string} [params.callbackEndpoint]
 * @param {Array}  [params.delegationChain=[]]
 * @returns {TaskEnvelopeBody}
 */
export function buildTaskEnvelopeBody(params) {
  if (!params.taskType || !TASK_TYPES[params.taskType.toUpperCase()]) {
    throw new Error(`buildTaskEnvelopeBody: invalid taskType ${params.taskType}`);
  }

  return {
    taskId:                 randomUUID(),
    taskType:               params.taskType,
    payload:                params.payload || {},
    callbackEndpoint:       params.callbackEndpoint || null,
    timeoutSeconds:         params.timeoutSeconds ?? 300,
    confidenceThreshold:    params.confidenceThreshold ?? 0.72,
    requiresHumanApproval:  params.requiresHumanApproval ?? false,
    delegationChain:        params.delegationChain || [],
    idempotencyKey:         randomUUID(),
    privacy:                params.privacy || null,
  };
}

/**
 * Construct a fully-signed AIP MessageEnvelope wrapping a TaskEnvelope.
 *
 * @param {object} params
 * @param {string} params.fromAgentType
 * @param {string} params.toDid
 * @param {string} params.sessionId
 * @param {TaskEnvelopeBody} params.taskBody
 * @returns {object} MessageEnvelope
 */
export function createTaskEnvelope(params) {
  if (!params.fromAgentType) throw new Error('createTaskEnvelope: fromAgentType required');
  if (!params.toDid)          throw new Error('createTaskEnvelope: toDid required');
  if (!params.sessionId)      throw new Error('createTaskEnvelope: sessionId required');
  if (!params.taskBody)       throw new Error('createTaskEnvelope: taskBody required');

  return createMessageEnvelope({
    fromAgentType: params.fromAgentType,
    toDid:          params.toDid,
    messageType:    MESSAGE_TYPES.TASK,
    sessionId:      params.sessionId,
    body:           params.taskBody,
  });
}

export default {
  buildTaskEnvelopeBody,
  createTaskEnvelope,
};