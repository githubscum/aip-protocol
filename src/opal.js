// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 AIP Protocol contributors

/**
 * @file opal.js
 * @description AIP v1.1.0 §13.1 OPAL Cycle — ORIENT → PLAN → EXECUTE → LEARN.
 * A first-class workflow primitive for orchestrator agents managing
 * multi-agent workflows. Product-neutral — does not import any
 * application-specific code.
 *
 * v1.1.0 change: removed the direct read of the
 * `AIP_CALLBACK_ENDPOINT` env var. The callback endpoint for TASK
 * envelopes is now an explicit per-call parameter (the host supplies
 * it; the AIP module does not consult the process environment).
 *
 * @module aip/opal
 * @author AIP Protocol contributors
 * @version 1.1.0
 */

import { writeAuditEntry } from './auditLog.js';
import { createWorkflow, WorkflowStateMachine } from './workflow.js';
import { createTaskEnvelope } from './taskEnvelope.js';
import { resolve } from './peerRegistry.js';
import { getDIDProvider } from './didProvider.js';
import { AIPError } from './errorBody.js';

// ──────────────────────────────────────────────────────────────────────────
// OPAL PHASE CONSTANTS (AIP §7.2)
// ──────────────────────────────────────────────────────────────────────────
export const OPAL_PHASES = Object.freeze({
  ORIENT:  'ORIENT',
  PLAN:    'PLAN',
  EXECUTE: 'EXECUTE',
  LEARN:   'LEARN',
});

// ──────────────────────────────────────────────────────────────────────────
// PUBLIC: OPALRunner
// ──────────────────────────────────────────────────────────────────────────

/**
 * OPALRunner — drives a single OPAL cycle. The orchestrator is supplied
 * by the host application; v0.2 will support remote orchestrators via DIDs.
 */
export class OPALRunner {
  /**
   * @param {object} params
   * @param {string} params.orchestratorAgentType - Local agent type for the
   *   orchestrator. The AIP module does not default this to any specific
   *   product; the caller supplies it.
   * @param {string} params.sessionId
   */
  constructor(params) {
    if (!params.orchestratorAgentType) {
      throw new AIPError('AIP_ERR_006', 'OPALRunner: orchestratorAgentType required');
    }
    if (!params.sessionId) {
      throw new AIPError('AIP_ERR_006', 'OPALRunner: sessionId required');
    }
    this.orchestratorAgentType = params.orchestratorAgentType;
    this.sessionId = params.sessionId;
    // v1.1.0: callbackEndpoint is an explicit orchestrator-supplied
    // value, not an env-var lookup. Hosts that previously set
    // AIP_CALLBACK_ENDPOINT should now pass it at OPALRunner
    // construction time (or omit it; the default null is valid).
    this.callbackEndpoint = params.callbackEndpoint || null;
    this.phase = null;
    this.orientResult = null;
    this.workflowEnvelope = null;
    this.executionResults = [];
    this.learnedInsights = [];
  }

  // ── ORIENT ──────────────────────────────────────────────────────────
  /**
   * Assess current state: which tasks are pending, which agents are
   * available, what context is available from Layer 4 snapshot.
   *
   * @param {object} params
   * @param {string[]} params.agentTypes - Local agent types to query
   * @param {object}   params.contextSnapshot - Layer 4 sanitized context
   * @returns {Promise<{availableAgents: string[], capabilities: object[], context: object}>}
   */
  async orient(params = {}) {
    this.phase = OPAL_PHASES.ORIENT;
    const agentTypes = params.agentTypes || [];
    const context = params.contextSnapshot || {};

    const availableAgents = [];
    const capabilities = [];

    // Identity comes from the registered DIDProvider; the AIP module
    // does not import any product-specific wrapper.
    const { getDID: getDIDFn } = getDIDProvider();
    for (const agentType of agentTypes) {
      try {
        const record = getDIDFn(agentType);
        availableAgents.push(record.did);
        capabilities.push({
          did: record.did,
          agentType,
          capabilityVector: record.document.capabilityVector,
        });
      } catch (err) {
        // Skip agents that can't be resolved
      }
    }

    this.orientResult = { availableAgents, capabilities, context };

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'DID_RESOLVED',
      actorAgentType: this.orchestratorAgentType,
      summary: `ORIENT: discovered ${availableAgents.length} agents`,
      payload: { availableAgents, capabilities },
    });

    return this.orientResult;
  }

  // ── PLAN ────────────────────────────────────────────────────────────
  /**
   * Construct the WorkflowEnvelope DAG — assigns tasks to agents, declares
   * dependencies, sets confidence thresholds, determines approval gates.
   *
   * @param {object} params
   * @param {Array<{stepId: string, taskType: string, agentType: string, dependsOn?: string[], payload: object, requiresHumanApproval?: boolean}>} params.stepDefs
   * @param {boolean} [params.principalApprovalRequired=false]
   * @returns {Promise<object>} The constructed WorkflowEnvelope
   */
  async plan(params = {}) {
    this.phase = OPAL_PHASES.PLAN;

    if (!this.orientResult) {
      throw new AIPError('AIP_ERR_006', 'PLAN called before ORIENT; run orient() first');
    }

    const { getDID: getDIDFn } = getDIDProvider();
    const orchestratorRecord = getDIDFn(this.orchestratorAgentType);

    const steps = (params.stepDefs || []).map(def => {
      const agentRecord = getDIDFn(def.agentType);
      return {
        stepId: def.stepId,
        taskType: def.taskType,
        assignedAgent: agentRecord.did,
        dependsOn: def.dependsOn || [],
        payload: def.payload || {},
        onSuccess: def.onSuccess || 'close',
        onFailure: def.onFailure || 'surface_to_principal',
        idempotencyKey: def.idempotencyKey || cryptoRandomUUID(),
        requiresHumanApproval: def.requiresHumanApproval ?? false,
      };
    });

    this.workflowEnvelope = createWorkflow({
      steps,
      orchestratorDID: orchestratorRecord.did,
      workflowType: 'dag',
      timeout: 600,
      principalApprovalRequired: params.principalApprovalRequired ?? false,
      auditLevel: 'standard',
    });

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'TASK_SUBMITTED',
      actorAgentType: this.orchestratorAgentType,
      summary: `PLAN: workflow ${this.workflowEnvelope.workflowId} planned with ${steps.length} steps`,
      payload: {
        workflowId: this.workflowEnvelope.workflowId,
        stepCount: steps.length,
        principalApprovalRequired: this.workflowEnvelope.principalApprovalRequired,
      },
    });

    return this.workflowEnvelope;
  }

  // ── EXECUTE ─────────────────────────────────────────────────────────
  /**
   * Dispatch TaskEnvelopes per the DAG schedule. In v0.1 this is local
   * (the executor is the local node); v0.2 will wire up remote dispatch.
   *
   * @param {object} params
   * @param {Function} params.dispatcher - async (step, taskEnvelope) => result
   *                                       Must return { ok, result?, error? }
   * @returns {Promise<Array<{stepId: string, ok: boolean, result?: any, error?: string}>>}
   */
  async execute(params) {
    if (!this.workflowEnvelope) {
      throw new AIPError('AIP_ERR_006', 'EXECUTE called before PLAN; run plan() first');
    }
    if (!params?.dispatcher) {
      throw new AIPError('AIP_ERR_006', 'EXECUTE requires params.dispatcher');
    }
    this.phase = OPAL_PHASES.EXECUTE;

    const { getDID: getDIDFn } = getDIDProvider();
    const orchestratorRecord = getDIDFn(this.orchestratorAgentType);

    const stateMachine = new WorkflowStateMachine(
      this.sessionId,
      this.workflowEnvelope.workflowId,
      this.orchestratorAgentType
    );

    const completed = new Set();
    const results = [];

    // Initialize all steps to PENDING
    for (const step of this.workflowEnvelope.steps) {
      stateMachine.initStep(step.stepId);
    }

    // Topological dispatch loop
    while (completed.size < this.workflowEnvelope.steps.length) {
      let progressed = false;

      for (const step of this.workflowEnvelope.steps) {
        if (completed.has(step.stepId)) continue;
        if (stateMachine.getState(step.stepId) !== 'PENDING') continue;

        // Check all dependencies are COMPLETE
        const deps = step.dependsOn || [];
        const depsReady = deps.every(dep => completed.has(dep));
        if (!depsReady) continue;

        // Construct TaskEnvelope for this step.
        // v1.1.0: callbackEndpoint comes from the OPALRunner
        // (supplied by the host) or from the step definition — never
        // from process.env.
        const taskEnvelope = createTaskEnvelope({
          fromAgentType: this.orchestratorAgentType,
          toDid: step.assignedAgent,
          sessionId: this.sessionId,
          taskBody: {
            taskId: cryptoRandomUUID(),
            taskType: step.taskType,
            payload: step.payload,
            callbackEndpoint: step.callbackEndpoint || this.callbackEndpoint,
            timeoutSeconds: 300,
            confidenceThreshold: 0.72,
            requiresHumanApproval: step.requiresHumanApproval || false,
            delegationChain: [],
            idempotencyKey: step.idempotencyKey,
          },
        });

        // Transition PENDING → RUNNING (TASK_STARTED audit entry)
        stateMachine.transition(step.stepId, 'RUNNING', {
          taskId: taskEnvelope.body.taskId,
        });

        // Dispatch
        let dispatchResult;
        try {
          dispatchResult = await params.dispatcher(step, taskEnvelope);
        } catch (err) {
          dispatchResult = { ok: false, error: err.message };
        }

        if (dispatchResult.ok) {
          stateMachine.transition(step.stepId, 'COMPLETE', {
            taskId: taskEnvelope.body.taskId,
            confidence: dispatchResult.result?.confidence,
          });
          completed.add(step.stepId);
          results.push({ stepId: step.stepId, ok: true, result: dispatchResult.result });
        } else {
          stateMachine.transition(step.stepId, 'FAILED', {
            taskId: taskEnvelope.body.taskId,
            error: dispatchResult.error,
          });
          completed.add(step.stepId);
          results.push({ stepId: step.stepId, ok: false, error: dispatchResult.error });
        }

        progressed = true;
      }

      if (!progressed) {
        // No progress means remaining steps have unmet dependencies
        // (which shouldn't happen since we validated the DAG, but be defensive)
        throw new AIPError('AIP_ERR_014', 'Workflow stalled: remaining steps have unmet dependencies');
      }
    }

    this.executionResults = results;

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'SESSION_CLOSE',
      actorAgentType: this.orchestratorAgentType,
      summary: `EXECUTE complete: ${results.filter(r => r.ok).length}/${results.length} steps succeeded`,
      payload: {
        workflowId: this.workflowEnvelope.workflowId,
        totalSteps: results.length,
        succeeded: results.filter(r => r.ok).length,
        failed: results.filter(r => !r.ok).length,
      },
    });

    return results;
  }

  // ── LEARN ───────────────────────────────────────────────────────────
  /**
   * Process ResultEnvelopes from all worker agents, update Layer 3 memory
   * with new insights, score results against confidence thresholds, and
   * prepare the next OPAL cycle.
   *
   * The AIP module is product-neutral — it does NOT import or call into
   * any host application. The caller MUST supply an `insightWriter` if
   * it wants LEARN to persist insights. Without an `insightWriter`, the
   * LEARN phase still extracts and audits the insights but does not
   * write them anywhere outside the audit chain.
   *
   * @param {object} params
   * @param {Function} [params.insightWriter] - async (insight) => void.
   *   Required to persist insights outside the audit log. The host
   *   application supplies this function at OPAL time.
   * @returns {Promise<{insights: object[], confidenceAvg: number, readyForNextCycle: boolean, persistedCount: number}>}
   */
  async learn(params = {}) {
    this.phase = OPAL_PHASES.LEARN;

    const insights = [];
    let confidenceSum = 0;
    let confidenceCount = 0;
    let persistedCount = 0;

    for (const stepResult of this.executionResults) {
      if (!stepResult.ok) continue;
      const result = stepResult.result;
      if (!result) continue;

      if (typeof result.confidence === 'number') {
        confidenceSum += result.confidence;
        confidenceCount += 1;
      }

      if (Array.isArray(result.insights)) {
        for (const insight of result.insights) {
          insights.push(insight);
          if (typeof params.insightWriter === 'function') {
            try {
              await params.insightWriter(insight);
              persistedCount += 1;
            } catch { /* non-fatal: persistence failure does not break LEARN */ }
          }
          // No fallback. The protocol layer never reaches into a product.
        }
      }
    }

    this.learnedInsights = insights;
    const confidenceAvg = confidenceCount > 0 ? confidenceSum / confidenceCount : 0;

    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'TASK_COMPLETE',
      actorAgentType: this.orchestratorAgentType,
      summary: `LEARN: extracted ${insights.length} insights, avg confidence ${confidenceAvg.toFixed(2)}`,
      payload: {
        insightCount: insights.length,
        confidenceAvg,
        readyForNextCycle: confidenceAvg >= 0.5,
      },
    });

    return { insights, confidenceAvg, readyForNextCycle: confidenceAvg >= 0.5, persistedCount };
  }

  // ── PHASE BOUNDARY HOOKS ─────────────────────────────────────────────
  // For callers that want to drive the cycle externally (e.g. a host
  // application's autonomous loop with its own domain-specific ORIENT/PLAN
  // logic) but still want the OPAL audit chain to track phase
  // boundaries. beginPhase records the start; endPhase records the
  // completion with arbitrary summary data.

  /**
   * Declare the start of an OPAL phase. Writes a TASK_STARTED-style
   * audit entry bound to the cycle's sessionId.
   *
   * @param {string} phaseName  - One of OPAL_PHASES
   * @param {object} [meta]     - Optional metadata to log
   */
  beginPhase(phaseName, meta = {}) {
    if (!Object.values(OPAL_PHASES).includes(phaseName)) {
      throw new AIPError('AIP_ERR_006', `OPALRunner.beginPhase: invalid phase ${phaseName}`);
    }
    this.phase = phaseName;
    this.phaseStartedAt = new Date().toISOString();
    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'TASK_STARTED',
      actorAgentType: this.orchestratorAgentType,
      summary: `OPAL ${phaseName} begin`,
      payload: { phase: phaseName, ...meta },
    });
  }

  /**
   * Declare the end of an OPAL phase. Writes a TASK_COMPLETE-style
   * audit entry and records the duration.
   *
   * @param {string} phaseName  - Should match the beginPhase call
   * @param {object} [meta]     - Optional metadata to log
   */
  endPhase(phaseName, meta = {}) {
    if (!Object.values(OPAL_PHASES).includes(phaseName)) {
      throw new AIPError('AIP_ERR_006', `OPALRunner.endPhase: invalid phase ${phaseName}`);
    }
    const endedAt = new Date().toISOString();
    const durationMs = this.phaseStartedAt
      ? new Date(endedAt).getTime() - new Date(this.phaseStartedAt).getTime()
      : null;
    writeAuditEntry({
      sessionId: this.sessionId,
      eventType: 'TASK_COMPLETE',
      actorAgentType: this.orchestratorAgentType,
      summary: `OPAL ${phaseName} end`,
      payload: { phase: phaseName, durationMs, endedAt, ...meta },
    });
    this.phase = null;
    this.phaseStartedAt = null;
  }

  /** The current phase name (null between begin/end), useful for error paths. */
  get currentPhase() {
    return this.phase ? { name: this.phase, startedAt: this.phaseStartedAt } : null;
  }
}

// ──────────────────────────────────────────────────────────────────────────
// INTERNAL: inline UUID generator (avoids import cycle)
// ──────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'crypto';
function cryptoRandomUUID() { return randomUUID(); }

// Default export
export default {
  OPALRunner,
  OPAL_PHASES,
};