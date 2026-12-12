import { abortableDelay } from "@rakazo/core";
import { smokeLog } from "./native-smoke.js";

/** Desktop composition supplies the existing database and service adapters. */
export interface NativeRuntimeService {
  /** Resolves only after readiness, rejects on failure or cancellation. */
  start(signal: AbortSignal): Promise<void>;
  /** Stops owned processes and waits for exit. Must also clean up a failed start. */
  stop(): Promise<void>;
}

export interface NativeRuntimeOptions {
  /** Optional managed sandbox supervisor owned for the lifetime of this runtime. */
  supervisor?: NativeRuntimeService;
  onStartStage?: (
    stage: "cleanup" | "postgres" | "migrate" | "supervisor" | "api" | "worker",
  ) => void;
  postgres: NativeRuntimeService;
  /** Use the approved upstream migration entry point, never a second migration runner. */
  migrate(signal: AbortSignal): Promise<void>;
  api: NativeRuntimeService;
  worker: NativeRuntimeService;
  onWorkerState?: (state: WorkerState) => void;
  onSupervisorState?: (state: WorkerState) => void;
  /** Origin of the existing web server, including its API and websocket routing. */
  origin: string;
}

export interface NativeBootResult {
  origin: string;
  readiness: "ready";
}

export type WorkerState = "ready" | "restarting" | "unhealthy";
export type NativeRuntimeStatus =
  | "stopped"
  | "starting"
  | "ready"
  | "degraded"
  | "stopping"
  | "failed";
const WORKER_RESTART_BACKOFF_MS = [1000, 2000, 4000];
const WORKER_STABLE_MS = 60_000;

/** One local host owns this lifecycle; unrelated hosts never share its serialization. */
export class NativeRuntime {
  private readonly options: NativeRuntimeOptions;
  private readonly origin: string;
  private state: NativeRuntimeStatus = "stopped";
  private pending: Promise<NativeBootResult> | undefined;
  private stopping: Promise<void> | undefined;
  private controller: AbortController | undefined;
  private owned: NativeRuntimeService[] = [];
  private workerRecovery: { controller: AbortController; pending: Promise<void> } | undefined;
  private workerAttempts = 0;
  private workerReadyAt = 0;
  private workerState: WorkerState = "unhealthy";
  private supervisorRecovery: { controller: AbortController; pending: Promise<void> } | undefined;
  private supervisorExits = 0;
  private supervisorAttempts = 0;
  private supervisorReadyAt = 0;
  private supervisorState: WorkerState = "unhealthy";

  constructor(options: NativeRuntimeOptions) {
    const url = new URL(options.origin);
    if (
      url.protocol !== "http:" ||
      url.hostname !== "127.0.0.1" ||
      !url.port ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error("Native runtime requires a loopback HTTP origin.");
    }
    this.options = options;
    this.origin = url.origin;
  }

  status(): NativeRuntimeStatus {
    return this.state;
  }

  workerStatus(): WorkerState {
    return this.workerState;
  }

  supervisorStatus(): WorkerState {
    return this.supervisorState;
  }

  supervisorExited() {
    if (!this.options.supervisor || !this.owned.includes(this.options.supervisor)) return;
    if (this.state !== "starting" && this.state !== "ready" && this.state !== "degraded") return;
    this.supervisorExits++;
    if (this.supervisorState === "ready") this.beginSupervisorRecovery();
  }

  private beginSupervisorRecovery() {
    if (Date.now() - this.supervisorReadyAt >= WORKER_STABLE_MS) this.supervisorAttempts = 0;
    const controller = new AbortController();
    const pending = this.recoverSupervisor(controller.signal).finally(() => {
      if (this.supervisorRecovery?.controller === controller) this.supervisorRecovery = undefined;
    });
    this.supervisorRecovery = { controller, pending };
    this.publishSupervisor("restarting");
  }

  private async recoverSupervisor(signal: AbortSignal) {
    const supervisor = this.options.supervisor;
    if (!supervisor) return;
    for (const delay of WORKER_RESTART_BACKOFF_MS.slice(this.supervisorAttempts)) {
      try {
        await abortableDelay(delay, signal);
        signal.throwIfAborted();
        await supervisor.stop();
        signal.throwIfAborted();
        this.supervisorAttempts++;
        const exits = this.supervisorExits;
        await supervisor.start(signal);
        signal.throwIfAborted();
        if (this.supervisorExits !== exits) continue;
        this.supervisorReadyAt = Date.now();
        this.publishSupervisor("ready");
        return;
      } catch {
        if (signal.aborted) return;
      }
    }
    await supervisor.stop().catch((error) => {
      smokeLog(
        `RAKAZO_DESKTOP_SMOKE supervisor-stop=${error instanceof Error ? error.name : "unknown"}`,
      );
    });
    if (!signal.aborted) this.publishSupervisor("unhealthy");
  }

  private publishSupervisor(state: WorkerState) {
    this.supervisorState = state;
    this.options.onSupervisorState?.(state);
  }

  workerExited() {
    if (this.state !== "ready") return;
    if (Date.now() - this.workerReadyAt >= WORKER_STABLE_MS) this.workerAttempts = 0;
    this.beginWorkerRecovery();
  }

  async retryWorker() {
    if (this.state !== "degraded") return;
    if (!this.workerRecovery) {
      this.workerAttempts = 0;
      this.beginWorkerRecovery();
    }
    await this.workerRecovery?.pending;
  }

  private beginWorkerRecovery() {
    this.state = "degraded";
    const controller = new AbortController();
    const pending = this.recoverWorker(controller.signal).finally(() => {
      this.workerRecovery = undefined;
    });
    this.workerRecovery = { controller, pending };
  }

  private async recoverWorker(signal: AbortSignal) {
    this.publishWorker("restarting");
    for (const delay of WORKER_RESTART_BACKOFF_MS.slice(this.workerAttempts)) {
      try {
        await abortableDelay(delay, signal);
        await this.options.worker.stop();
        signal.throwIfAborted();
        this.workerAttempts++;
        await this.options.worker.start(signal);
        signal.throwIfAborted();
        this.workerReadyAt = Date.now();
        this.state = "ready";
        this.publishWorker("ready");
        return;
      } catch {
        if (signal.aborted) return;
      }
    }
    await this.options.worker.stop().catch((error) => {
      smokeLog(
        `RAKAZO_DESKTOP_SMOKE worker-stop=${error instanceof Error ? error.name : "unknown"}`,
      );
    });
    if (!signal.aborted) this.publishWorker("unhealthy");
  }

  private publishWorker(state: WorkerState) {
    this.workerState = state;
    this.options.onWorkerState?.(state);
  }

  start(): Promise<NativeBootResult> {
    if (this.stopping) return Promise.reject(new Error("Native runtime is stopping."));
    if (this.pending) return this.pending;
    if (this.state === "ready") return Promise.resolve(this.result());
    if (this.state === "degraded") return Promise.reject(new Error("Native worker is recovering."));
    const controller = new AbortController();
    this.controller = controller;
    this.state = "starting";
    const pending = this.boot(controller.signal).finally(() => {
      if (this.pending === pending) this.pending = undefined;
      if (this.controller === controller) this.controller = undefined;
    });
    this.pending = pending;
    return pending;
  }

  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.controller?.abort();
    const recovery = this.workerRecovery;
    recovery?.controller.abort();
    const supervisorRecovery = this.supervisorRecovery;
    supervisorRecovery?.controller.abort();
    this.state = "stopping";
    const pending = this.pending;
    const stopping = (async () => {
      await pending?.catch(() => undefined);
      await recovery?.pending;
      await supervisorRecovery?.pending;
      try {
        await this.cleanup();
        this.state = "stopped";
        this.workerState = "unhealthy";
        this.supervisorState = "unhealthy";
      } catch {
        this.state = "failed";
        throw new Error("Native runtime cleanup failed.");
      }
    })().finally(() => {
      if (this.stopping === stopping) this.stopping = undefined;
    });
    this.stopping = stopping;
    return stopping;
  }

  private result(): NativeBootResult {
    return { origin: this.origin, readiness: "ready" };
  }

  private async boot(signal: AbortSignal): Promise<NativeBootResult> {
    try {
      this.options.onStartStage?.("cleanup");
      // Retry retained cleanup before starting replacements.
      await this.cleanup();
      signal.throwIfAborted();
      this.options.onStartStage?.("postgres");
      smokeLog("RAKAZO_DESKTOP_SMOKE service=postgres");
      await this.startService(this.options.postgres, signal);
      this.options.onStartStage?.("migrate");
      smokeLog("RAKAZO_DESKTOP_SMOKE service=migrate");
      await this.options.migrate(signal);
      signal.throwIfAborted();
      if (this.options.supervisor) {
        this.options.onStartStage?.("supervisor");
        smokeLog("RAKAZO_DESKTOP_SMOKE service=supervisor");
        const exits = this.supervisorExits;
        await this.startService(this.options.supervisor, signal);
        this.supervisorAttempts = 0;
        this.supervisorReadyAt = Date.now();
        if (this.supervisorExits === exits) this.supervisorState = "ready";
        else this.beginSupervisorRecovery();
      }
      this.options.onStartStage?.("api");
      smokeLog("RAKAZO_DESKTOP_SMOKE service=api");
      await this.startService(this.options.api, signal);
      this.options.onStartStage?.("worker");
      smokeLog("RAKAZO_DESKTOP_SMOKE service=worker");
      await this.startService(this.options.worker, signal);
      this.state = "ready";
      this.workerAttempts = 0;
      this.workerReadyAt = Date.now();
      this.workerState = "ready";
      return this.result();
    } catch (error) {
      smokeLog(
        `RAKAZO_DESKTOP_SMOKE runtime=${error instanceof Error ? error.message : "unknown"}`,
      );
      this.state = "failed";
      const recovery = this.supervisorRecovery;
      recovery?.controller.abort();
      await recovery?.pending;
      this.supervisorState = "unhealthy";
      await this.cleanup().catch(() => undefined);
      // Child output and connection strings must not escape through UI errors.
      throw new Error("Native runtime could not start.", { cause: error });
    }
  }

  private async startService(service: NativeRuntimeService, signal: AbortSignal) {
    signal.throwIfAborted();
    this.owned.push(service);
    await service.start(signal);
    signal.throwIfAborted();
  }

  private async cleanup(): Promise<void> {
    // Do not stop Postgres while a dependent process might still be writing.
    while (this.owned.length) {
      const service = this.owned[this.owned.length - 1];
      if (!service) break;
      await service.stop();
      this.owned.pop();
    }
  }
}
