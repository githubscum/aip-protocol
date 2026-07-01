// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file errorBody.js
 * @description AIP v1.0 §6.6 ERROR Message Body — typed error envelope.
 * Maps to Appendix B error code registry (AIP_ERR_001 through AIP_ERR_020).
 *
 * @module aip/errorBody
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import { createMessageEnvelope } from './messageEnvelope.js';
import { MESSAGE_TYPES, AIP_ERROR_CODES } from './constants.js';

/**
 * @typedef {Object} ErrorBody
 * @property {string|null} taskId
 * @property {string}      errorCode       AIP_ERR_NNN
 * @property {string}      errorMessage
 * @property {boolean}     retryable
 * @property {number|null} retryAfterSeconds
 * @property {object}      [diagnostics]
 */

/**
 * Build an AIP ERROR body. Validates the errorCode against the Appendix B registry.
 *
 * @param {object} params
 * @param {string|null} params.taskId
 * @param {string} params.errorCode        AIP_ERR_NNN
 * @param {string} params.errorMessage
 * @param {boolean} [params.retryable=false]
 * @param {number|null} [params.retryAfterSeconds=null]
 * @param {object} [params.diagnostics]
 * @returns {ErrorBody}
 */
export function buildErrorBody(params) {
  if (!params.errorCode) throw new Error('buildErrorBody: errorCode required');
  const codeDef = AIP_ERROR_CODES[params.errorCode];
  if (!codeDef) {
    throw new Error(`buildErrorBody: unknown errorCode ${params.errorCode}; must be AIP_ERR_001..AIP_ERR_020`);
  }

  return {
    taskId:             params.taskId ?? null,
    errorCode:          params.errorCode,
    errorMessage:       params.errorMessage || '',
    retryable:          params.retryable ?? codeDef.retryable,
    retryAfterSeconds:  params.retryAfterSeconds ?? null,
    diagnostics:        params.diagnostics || undefined,
  };
}

/**
 * Construct a signed AIP MessageEnvelope wrapping an ERROR body.
 *
 * @param {object} params
 * @param {string} params.fromAgentType
 * @param {string} params.toDid
 * @param {string} params.sessionId
 * @param {ErrorBody} params.errorBody
 * @returns {object} MessageEnvelope
 */
export function createErrorEnvelope(params) {
  if (!params.fromAgentType) throw new Error('createErrorEnvelope: fromAgentType required');
  if (!params.toDid)          throw new Error('createErrorEnvelope: toDid required');
  if (!params.sessionId)      throw new Error('createErrorEnvelope: sessionId required');
  if (!params.errorBody)      throw new Error('createErrorEnvelope: errorBody required');

  return createMessageEnvelope({
    fromAgentType: params.fromAgentType,
    toDid:          params.toDid,
    messageType:    MESSAGE_TYPES.ERROR,
    sessionId:      params.sessionId,
    body:           params.errorBody,
  });
}

/**
 * Convenience class to throw typed AIP errors.
 */
export class AIPError extends Error {
  /**
   * @param {string} errorCode  AIP_ERR_NNN
   * @param {string} message
   * @param {object} [diagnostics]
   */
  constructor(errorCode, message, diagnostics) {
    super(message);
    this.name = 'AIPError';
    this.code = errorCode;
    this.diagnostics = diagnostics || null;
  }
}

export default {
  buildErrorBody,
  createErrorEnvelope,
  AIPError,
};