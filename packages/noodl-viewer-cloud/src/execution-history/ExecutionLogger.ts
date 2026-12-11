/**
 * ExecutionLogger - High-level API for logging workflow executions
 *
 * Provides lifecycle methods for tracking workflow and node executions.
 * Wraps ExecutionStore with additional features like:
 * - Configuration for enabling/disabling capture
 * - Automatic data truncation
 * - State management for current execution
 * - Retention policy enforcement
 *
 * @module execution-history/ExecutionLogger
 *
 * @example
 * ```typescript
 * const logger = new ExecutionLogger(store, { enabled: true });
 *
 * // Start a workflow execution
 * const execId = logger.startExecution({
 *   workflowId: 'wf-123',
 *   workflowName: 'My Workflow',
 *   triggerType: 'webhook',
 *   triggerData: { path: '/api/hook' }
 * });
 *
 * // Log node executions
 * const stepId = logger.startNode({
 *   nodeId: 'node-1',
 *   nodeType: 'noodl.logic.condition',
 *   inputData: { value: true }
 * });
 * logger.completeNode(stepId, true, { result: false });
 *
 * // Complete the workflow
 * logger.completeExecution(true);
 * ```
 */

import type { ExecutionStore } from './store';
import type { TriggerType } from './types';

/**
 * Configuration for ExecutionLogger
 */
export interface LoggerConfig {
  /** Whether logging is enabled (default: true) */
  enabled: boolean;

  /** Whether to capture input data for nodes (default: true) */
  captureInputs: boolean;

  /** Whether to capture output data for nodes (default: true) */
  captureOutputs: boolean;

  /** Maximum size for JSON data in bytes (default: 100KB) */
  maxDataSize: number;

  /** Number of days to retain execution records (default: 30) */
  retentionDays: number;
}

/**
 * Parameters for starting an execution
 */
export interface StartExecutionParams {
  /** ID of the workflow component */
  workflowId: string;

  /** Display name of the workflow */
  workflowName: string;

  /** Type of trigger that started the workflow */
  triggerType: TriggerType;

  /** Trigger-specific data */
  triggerData?: Record<string, unknown>;

  /** Additional metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Parameters for starting a node execution
 */
export interface StartNodeParams {
  /** ID of the node in the graph */
  nodeId: string;

  /** Type of node */
  nodeType: string;

  /** Display name of the node */
  nodeName?: string;

  /** Input data received by the node */
  inputData?: Record<string, unknown>;
}

/** Default logger configuration */
const DEFAULT_CONFIG: LoggerConfig = {
  enabled: true,
  captureInputs: true,
  captureOutputs: true,
  maxDataSize: 100_000, // 100KB
  retentionDays: 30
};

/**
 * FED-007 AC1 — the sentence a run gets when it answered but a step inside it failed.
 *
 * It says BOTH things on purpose. "A step failed" alone reads as a run that fell over, and the
 * person looking at this row is about to see a 200 in the trigger data and disbelieve the
 * record. Naming the node is the same argument FED-006's ruling 1 made one layer down: a
 * failure with no subject sends you scrolling.
 */
function describeStepFailure(failure: { nodeId: string; nodeName?: string; message?: string }): string {
  const subject = failure.nodeName || failure.nodeId;
  const because = failure.message ? ` — ${failure.message}` : '';
  return `The run answered, but a step failed: ${subject}${because}`;
}

/**
 * ExecutionLogger class
 *
 * High-level API for logging workflow executions with lifecycle management.
 */
export class ExecutionLogger {
  private store: ExecutionStore;
  private config: LoggerConfig;

  // Current execution state
  private currentExecutionId: string | null = null;
  private executionStartTime: number = 0;
  private stepIndex: number = 0;

  // Track active steps for timing
  private activeSteps: Map<string, number> = new Map();

  /**
   * FED-007 AC1 — the first step of this run that failed, or null.
   *
   * 🔴 **A run whose record contains a failed step does not read `success`.** Ruled by Richard,
   * 2026-09-20, on FED-006's shots: three schedule fires all read `success`, in green, including
   * the one where a feed was down. The status was about whether a reply was sent
   * (`WorkflowRunner`: `response.statusCode >= 200 && < 300`) rather than about whether the work
   * happened, and a graph that catches its own failure and answers 200 — which is the shape
   * every well-wired graph has, because CWF-018 requires the failure path to reach a Response
   * node — recorded a green row over a broken poll.
   *
   * ⚠️ **This is the caller's `success` being OVERRULED, never the other way round.** A run that
   * ends badly stays `error` with its own message; a run that ends well but stepped in something
   * becomes `error` and borrows the step's message, because the step's message is the only one
   * anybody wrote.
   *
   * Why here rather than in `WorkflowRunner`: eight call sites complete an execution — the
   * cloud-function runner, the workflow engine, the dispatcher twice, the backup manager twice,
   * the backup subsystem, the file subsystem — and all eight write through this object. The same
   * argument `BoundedExecutionLogger` makes for bounding here.
   *
   * ⚠️ `skipped` is not a failure and does not count. A skipped step is a branch not taken.
   */
  private firstStepFailure: { nodeId: string; nodeName?: string; message?: string } | null = null;

  /**
   * What each open step is called, so a failure can name its node. `completeNode` is handed a
   * step id and nothing else, and "a step failed" with no subject is the complaint FED-006's
   * ruling 1 already fixed one layer down.
   */
  private openStepNames: Map<string, { nodeId: string; nodeName?: string }> = new Map();

  /**
   * Create an ExecutionLogger
   *
   * @param store - ExecutionStore instance
   * @param config - Optional configuration overrides
   */
  constructor(store: ExecutionStore, config?: Partial<LoggerConfig>) {
    this.store = store;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // ===========================================================================
  // CONFIGURATION
  // ===========================================================================

  /**
   * Check if logging is enabled
   */
  get isEnabled(): boolean {
    return this.config.enabled;
  }

  /**
   * Enable or disable logging
   */
  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
  }

  /**
   * Update configuration
   */
  updateConfig(updates: Partial<LoggerConfig>): void {
    this.config = { ...this.config, ...updates };
  }

  /**
   * Get current configuration
   */
  getConfig(): Readonly<LoggerConfig> {
    return { ...this.config };
  }

  // ===========================================================================
  // EXECUTION LIFECYCLE
  // ===========================================================================

  /**
   * Start logging a workflow execution
   *
   * @param params - Execution parameters
   * @returns Execution ID (empty string if logging is disabled)
   */
  startExecution(params: StartExecutionParams): string {
    if (!this.config.enabled) {
      return '';
    }

    // Clean up any previous execution state
    this.resetState();

    const now = Date.now();
    this.executionStartTime = now;

    const executionId = this.store.createExecution({
      workflowId: params.workflowId,
      workflowName: params.workflowName,
      triggerType: params.triggerType,
      triggerData: this.truncateData(params.triggerData),
      status: 'running',
      startedAt: now,
      metadata: this.truncateData(params.metadata)
    });

    this.currentExecutionId = executionId;
    return executionId;
  }

  /**
   * Complete the current workflow execution
   *
   * 🔴 **FED-007 AC1: `success` here is what the CALLER observed, not what the run did.** A run
   * that recorded a failed step is `error` whatever the caller says — see
   * {@link firstStepFailure}. The reverse never happens: a caller reporting failure is always
   * believed.
   *
   * @param success - Whether the execution succeeded
   * @param error - Error if execution failed
   */
  completeExecution(success: boolean, error?: Error): void {
    if (!this.config.enabled || !this.currentExecutionId) {
      return;
    }

    const now = Date.now();
    const durationMs = now - this.executionStartTime;

    // The caller said the run was fine and a step inside it was not. The step wins, and it
    // brings the only message anybody wrote — `errorStack` stays empty because a step failure
    // is not a throw at this level and inventing a stack here would point at this file.
    const failedStep = success && !error ? this.firstStepFailure : null;
    const stepErrorMessage = failedStep ? describeStepFailure(failedStep) : undefined;

    this.store.updateExecution(this.currentExecutionId, {
      status: success && !failedStep ? 'success' : 'error',
      completedAt: now,
      durationMs,
      errorMessage: error?.message ?? stepErrorMessage,
      errorStack: error?.stack
    });

    // Clean up state
    this.resetState();
  }

  /**
   * P142 DUR-002 — carry on logging an execution that already has a record. A workflow run resumed after a restart,
   * or woken after a long wait, continues ITS OWN record (the id its caller was given) rather than starting another:
   * the status goes back to `running`, the steps already logged stay, new steps are numbered after them, and a step
   * that failed in an earlier part of the run still makes the run `error` (FED-007), unless it is one of
   * `ignoreStepIds`: a row closed only because the process died under it, whose step then ran again.
   *
   * @returns false when there is no such record (retention pruned it); the caller then starts a new one.
   */
  continueExecution(executionId: string, ignoreStepIds: ReadonlySet<string> = new Set()): boolean {
    if (!this.config.enabled || !executionId) {
      return false;
    }
    const existing = this.store.getExecution(executionId);
    if (!existing) return false;

    this.resetState();
    this.currentExecutionId = executionId;
    this.executionStartTime = existing.startedAt;
    const steps = this.store.getStepsForExecution(executionId);
    this.stepIndex = steps.reduce((n, s) => Math.max(n, s.stepIndex + 1), 0);
    const failed = steps.find((s) => s.status === 'error' && !ignoreStepIds.has(s.id));
    if (failed) this.firstStepFailure = { nodeId: failed.nodeId, nodeName: failed.nodeName, message: failed.errorMessage };

    // `null` clears the column: the run is open again until it completes.
    this.store.updateExecution(executionId, {
      status: 'running',
      completedAt: null as unknown as number,
      durationMs: null as unknown as number,
      errorMessage: null as unknown as string
    });
    return true;
  }

  /**
   * Get the current execution ID
   */
  getCurrentExecutionId(): string | null {
    return this.currentExecutionId;
  }

  /**
   * Check if there's an active execution
   */
  hasActiveExecution(): boolean {
    return this.currentExecutionId !== null;
  }

  // ===========================================================================
  // NODE LIFECYCLE
  // ===========================================================================

  /**
   * Start logging a node execution
   *
   * @param params - Node parameters
   * @returns Step ID (empty string if logging is disabled or no active execution)
   */
  startNode(params: StartNodeParams): string {
    if (!this.config.enabled || !this.currentExecutionId) {
      return '';
    }

    const now = Date.now();

    const stepId = this.store.addStep({
      executionId: this.currentExecutionId,
      nodeId: params.nodeId,
      nodeType: params.nodeType,
      nodeName: params.nodeName,
      stepIndex: this.stepIndex++,
      startedAt: now,
      status: 'running',
      inputData: this.config.captureInputs ? this.truncateData(params.inputData) : undefined
    });

    // Track start time for duration calculation
    this.activeSteps.set(stepId, now);
    this.openStepNames.set(stepId, { nodeId: params.nodeId, nodeName: params.nodeName });

    return stepId;
  }

  /**
   * Complete a node execution
   *
   * @param stepId - Step ID returned from startNode
   * @param success - Whether the node execution succeeded
   * @param outputData - Output data produced by the node
   * @param error - Error if node failed
   */
  completeNode(stepId: string, success: boolean, outputData?: Record<string, unknown>, error?: Error): void {
    if (!this.config.enabled || !stepId) {
      return;
    }

    const now = Date.now();
    const startTime = this.activeSteps.get(stepId);
    const durationMs = startTime ? now - startTime : undefined;

    // FED-007 AC1. The FIRST failure is kept rather than the last: it is the one that explains
    // the others, and a run that fails a step per item would otherwise be named after item 200.
    if (!success && !this.firstStepFailure) {
      const named = this.openStepNames.get(stepId);
      this.firstStepFailure = {
        nodeId: named ? named.nodeId : stepId,
        nodeName: named ? named.nodeName : undefined,
        message: error?.message
      };
    }

    this.store.updateStep(stepId, {
      status: success ? 'success' : 'error',
      completedAt: now,
      durationMs,
      outputData: this.config.captureOutputs ? this.truncateData(outputData) : undefined,
      errorMessage: error?.message
    });

    // Clean up tracking
    this.activeSteps.delete(stepId);
    this.openStepNames.delete(stepId);
  }

  /**
   * Mark a node as skipped
   *
   * @param params - Node parameters
   * @returns Step ID
   */
  skipNode(params: StartNodeParams): string {
    if (!this.config.enabled || !this.currentExecutionId) {
      return '';
    }

    const now = Date.now();

    return this.store.addStep({
      executionId: this.currentExecutionId,
      nodeId: params.nodeId,
      nodeType: params.nodeType,
      nodeName: params.nodeName,
      stepIndex: this.stepIndex++,
      startedAt: now,
      completedAt: now,
      durationMs: 0,
      status: 'skipped'
    });
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  /**
   * Truncate data if it exceeds the maximum size
   */
  private truncateData(data?: Record<string, unknown>): Record<string, unknown> | undefined {
    if (data === undefined || data === null) {
      return undefined;
    }

    try {
      const json = JSON.stringify(data);
      if (json.length <= this.config.maxDataSize) {
        return data;
      }

      // Return truncated indicator
      return {
        __truncated: true,
        __originalSize: json.length,
        __maxSize: this.config.maxDataSize,
        __preview: json.substring(0, 1000) + '...'
      };
    } catch (e) {
      return {
        __error: 'Failed to serialize data',
        __message: e instanceof Error ? e.message : 'Unknown error'
      };
    }
  }

  /**
   * Reset internal state
   */
  private resetState(): void {
    this.currentExecutionId = null;
    this.executionStartTime = 0;
    this.stepIndex = 0;
    this.activeSteps.clear();
    this.openStepNames.clear();
    this.firstStepFailure = null;
  }

  // ===========================================================================
  // RETENTION
  // ===========================================================================

  /**
   * Run retention cleanup based on configured policy
   *
   * @returns Number of executions deleted
   */
  runRetentionCleanup(): number {
    const maxAgeMs = this.config.retentionDays * 24 * 60 * 60 * 1000;
    return this.store.cleanupByAge(maxAgeMs);
  }

  /**
   * Get the underlying store for advanced queries
   */
  getStore(): ExecutionStore {
    return this.store;
  }
}
