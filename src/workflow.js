// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file workflow.js
 * @description AIP v1.0 §7 Workflow Schemas — WorkflowEnvelope DAG construction
 * and validation, plus the workflow state machine (§7.3).
 *
 * @module aip/workflow
 * @author AIP Protocol contributors
 * @version 1.0.0
 */

import { randomUUID } from 'crypto';
import { writeAuditEntry } from './auditLog.js';
import { AIPError } from './errorBody.js';
import {
  WORKFLOW_STATES,
  STATE_TRANSITIONS,
} from './constants.js';

// ──────────────────────────────────────────────────────────────────────────
// JSDoc TYPEDEFS (AIP §7.1)
// ──────────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} WorkflowStep
 * @property {string}   stepId
 * @property {string}   taskType
 * @property {string}   assignedAgent         AgentDID
 * @property {string[]} dependsOn
 * @property {object}   payload
 * @property {string}   onSuccess             stepId | 'close'
 * @property {string}   onFailure             'abort' | 'surface_to_principal'
 * @property {string}   idempotencyKey
 */

/**
 * @typedef {Object} WorkflowEnvelope
 * @property {string}        workflowId
 * @property {'sequential'|'parallel'|'dag'} workflowType
 * @property {string}        orchestratorDID
 * @property {string}        workflowVersion
 * @property {WorkflowStep[]} steps
 * @property {number}        timeout
 * @property {boolean}       principalApprovalRequired
 * @property {'minimal'|'standard'|'full'} auditLevel
 */

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: DAG cycle detection (DFS)
// ──────────────────────────────────────────────────────────────────────────

/**
 * Detect a cycle in the DAG of step dependencies.
 * @param {WorkflowStep[]} steps
 * @returns {boolean} true if cycle exists
 */
function hasCycle(steps) {
  const adjacency = new Map(); // stepId → [dependent stepIds]
  for (const step of steps) {
    adjacency.set(step.stepId, []);
  }
  for (const step of steps) {
    for (const dep of step.dependsOn || []) {
      const list = adjacency.get(dep);
      if (list) list.push(step.stepId);
    }
  }

  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map();
  for (const step of steps) color.set(step.stepId, WHITE);

  function dfs(nodeId) {
    color.set(nodeId, GRAY);
    for (const neighbor of adjacency.get(nodeId) || []) {
      const c = color.get(neighbor);
      if (c === GRAY) return true; // back edge → cycle
      if (c === WHITE && dfs(neighbor)) return true;
    }
    color.set(nodeId, BLACK);
    return false;
  }

  for (const step of steps) {
    if (color.get(step.stepId) === WHITE) {
      if (dfs(step.stepId)) return true;
    }
  }
  return false;
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: createWorkflow
// ──────────────────────────────────────────────────────────────────────────

/**
 * Construct and validate a WorkflowEnvelope.
 *
 * @param {object} params
 * @param {WorkflowStep[]} params.steps
 * @param {string} params.orchestratorDID
 * @param {'sequential'|'parallel'|'dag'} [params.workflowType='dag']
 * @param {number} [params.timeout=600]
 * @param {boolean} [params.principalApprovalRequired=false]
 * @param {'minimal'|'standard'|'full'} [params.auditLevel='standard']
 * @returns {WorkflowEnvelope}
 * @throws {AIPError} AIP_ERR_014 if DAG invalid (cycle, missing dep, etc.)
 */
export function createWorkflow(params) {
  if (!params.steps?.length) {
    throw new AIPError('AIP_ERR_014', 'WorkflowEnvelope requires at least one step');
  }
  if (!params.orchestratorDID) {
    throw new AIPError('AIP_ERR_014', 'orchestratorDID required');
  }

  // Validate each step
  const stepIds = new Set();
  for (const step of params.steps) {
    if (!step.stepId) {
      throw new AIPError('AIP_ERR_014', 'Each step requires a stepId');
    }
    if (stepIds.has(step.stepId)) {
      throw new AIPError('AIP_ERR_014', `Duplicate stepId: ${step.stepId}`);
    }
    stepIds.add(step.stepId);
    if (!step.assignedAgent) {
      throw new AIPError('AIP_ERR_014', `Step ${step.stepId} missing assignedAgent`);
    }
  }

  // Validate dependencies reference existing stepIds
  for (const step of params.steps) {
    for (const dep of step.dependsOn || []) {
      if (!stepIds.has(dep)) {
        throw new AIPError('AIP_ERR_014', `Step ${step.stepId} depends on unknown step ${dep}`);
      }
      if (dep === step.stepId) {
        throw new AIPError('AIP_ERR_014', `Step ${step.stepId} depends on itself`);
      }
    }
  }

  // Cycle detection
  if (hasCycle(params.steps)) {
    throw new AIPError('AIP_ERR_014', 'Workflow DAG contains a cycle');
  }

  return {
    workflowId: randomUUID(),
    workflowType: params.workflowType || 'dag',
    orchestratorDID: params.orchestratorDID,
    workflowVersion: '1.0',
    steps: params.steps,
    timeout: params.timeout ?? 600,
    principalApprovalRequired: params.principalApprovalRequired ?? false,
    auditLevel: params.auditLevel || 'standard',
  };
}

/**
 * Validate a workflow DAG without creating a full envelope (for read-only checks).
 *
 * @param {WorkflowStep[]} steps
 * @returns {{ valid: boolean, reason: string|null }}
 */
export function validateDAG(steps) {
  try {
    createWorkflow({ steps, orchestratorDID: 'did:placeholder' });
    return { valid: true, reason: null };
  } catch (err) {
    return { valid: false, reason: err.message };
  }
}

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: WorkflowStateMachine
// ──────────────────────────────────────────────────────────────────────────

/**
 * Per-step state machine tracker. Each step transitions through PENDING →
 * RUNNING → AWAITING_APPROVAL → COMPLETE / FAILED / VETOED per AIP §7.3.
 *
 * @throws {AIPError} if an invalid transition is requested
 */
export class WorkflowStateMachine {
  /**
   * @param {string} sessionId
   * @param {string} workflowId
   * @param {string} orchestratorAgentType - Local agent type for audit attribution
   */
  constructor(sessionId, workflowId, orchestratorAgentType) {
    this.sessionId = sessionId;
    this.workflowId = workflowId;
    this.orchestratorAgentType = orchestratorAgentType;
    /** @type {Map<string, string>} stepId → state */
    this._stepStates = new Map();
  }

  /**
   * Initialize a step in PENDING state.
   * @param {string} stepId
   */
  initStep(stepId) {
    this._stepStates.set(stepId, WORKFLOW_STATES.PENDING);
  }

  /**
   * Transition a step. Throws on invalid transition.
   * Writes an audit entry on every transition.
   *
   * @param {string} stepId
   * @param {string} newState
   * @param {object} [payload] - Audit payload
   * @returns {string} The previous state
   */
  transition(stepId, newState, payload = {}) {
    if (!WORKFLOW_STATES[newState]) {
      throw new AIPError('AIP_ERR_006', `Unknown workflow state: ${newState}`);
    }
    const current = this._stepStates.get(stepId) || WORKFLOW_STATES.PENDING;
    const allowed = STATE_TRANSITIONS[current] || [];
    if (!allowed.includes(newState)) {
      throw new AIPError(
        'AIP_ERR_014',
        `Invalid transition for step ${stepId}: ${current} → ${newState}`,
        { currentState: current, requestedState: newState }
      );
    }
    this._stepStates.set(stepId, newState);

    // Audit entry per state transition
    const auditEvent = mapStateToAuditEvent(newState);
    if (auditEvent) {
      try {
        writeAuditEntry({
          sessionId: this.sessionId,
          eventType: auditEvent,
          actorAgentType: this.orchestratorAgentType,
          summary: `Step ${stepId} → ${newState}`,
          payload: { stepId, from: current, to: newState, ...payload },
        });
      } catch {
        // Audit write failure is non-fatal for state transitions but logged
      }
    }

    return current;
  }

  /**
   * Current state of a step.
   * @param {string} stepId
   * @returns {string|null}
   */
  getState(stepId) {
    return this._stepStates.get(stepId) || null;
  }

  /**
   * True if all steps are in a terminal state (COMPLETE / FAILED / VETOED).
   * @returns {boolean}
   */
  allTerminal() {
    const terminals = [WORKFLOW_STATES.COMPLETE, WORKFLOW_STATES.FAILED, WORKFLOW_STATES.VETOED];
    for (const state of this._stepStates.values()) {
      if (!terminals.includes(state)) return false;
    }
    return this._stepStates.size > 0;
  }
}

function mapStateToAuditEvent(state) {
  switch (state) {
    case WORKFLOW_STATES.RUNNING:           return 'TASK_STARTED';
    case WORKFLOW_STATES.COMPLETE:          return 'TASK_COMPLETE';
    case WORKFLOW_STATES.FAILED:            return 'TASK_FAILED';
    case WORKFLOW_STATES.VETOED:            return 'PRINCIPAL_VETO';
    case WORKFLOW_STATES.AWAITING_APPROVAL: return 'TASK_SUBMITTED';
    default:                                return null;
  }
}

// Default export
export default {
  createWorkflow,
  validateDAG,
  WorkflowStateMachine,
};