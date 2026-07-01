// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file resultEnvelope.js
 * @description AIP v1.0 §6.5 ResultEnvelope — typed result delivery body.
 *
 * @module aip/resultEnvelope
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import { createMessageEnvelope } from './messageEnvelope.js';
import { MESSAGE_TYPES } from './constants.js';

/**
 * @typedef {Object} ResultEnvelopeBody
 * @property {string}        taskId
 * @property {string}        resultType
 * @property {object}        payload
 * @property {string}        auditToken
 * @property {number}        actualCost
 * @property {number|null}   tokensUsed
 * @property {string}        modelUsed
 * @property {Object<string, number>} pipelineTimings
 */

/**
 * Build an AIP ResultEnvelope body.
 *
 * @param {object} params
 * @param {string} params.taskId
 * @param {string} params.resultType
 * @param {object} params.payload
 * @param {string} [params.auditToken]
 * @param {number} [params.actualCost=0]
 * @param {number|null} [params.tokensUsed=null]
 * @param {string}  [params.modelUsed='unknown']
 * @param {object}  [params.pipelineTimings={}]
 * @returns {ResultEnvelopeBody}
 */
export function buildResultEnvelopeBody(params) {
  if (!params.taskId) throw new Error('buildResultEnvelopeBody: taskId required');
  if (!params.resultType) throw new Error('buildResultEnvelopeBody: resultType required');

  return {
    taskId:          params.taskId,
    resultType:      params.resultType,
    payload:         params.payload || {},
    auditToken:      params.auditToken || '',
    actualCost:      params.actualCost ?? 0,
    tokensUsed:      params.tokensUsed ?? null,
    modelUsed:       params.modelUsed || 'unknown',
    pipelineTimings: params.pipelineTimings || {},
  };
}

/**
 * Construct a signed AIP MessageEnvelope wrapping a ResultEnvelope.
 *
 * @param {object} params
 * @param {string} params.fromAgentType
 * @param {string} params.toDid
 * @param {string} params.sessionId
 * @param {ResultEnvelopeBody} params.resultBody
 * @returns {object} MessageEnvelope
 */
export function createResultEnvelope(params) {
  if (!params.fromAgentType) throw new Error('createResultEnvelope: fromAgentType required');
  if (!params.toDid)          throw new Error('createResultEnvelope: toDid required');
  if (!params.sessionId)      throw new Error('createResultEnvelope: sessionId required');
  if (!params.resultBody)     throw new Error('createResultEnvelope: resultBody required');

  return createMessageEnvelope({
    fromAgentType: params.fromAgentType,
    toDid:          params.toDid,
    messageType:    MESSAGE_TYPES.RESULT,
    sessionId:      params.sessionId,
    body:           params.resultBody,
  });
}

export default {
  buildResultEnvelopeBody,
  createResultEnvelope,
};