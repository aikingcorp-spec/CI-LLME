import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeRuntime } from "./native-runtime.js";

function fixture() {
  vi.useFakeTimers();
  const service = () => ({
    start: vi.fn(async (_signal: AbortSignal) => {}),
    stop: vi.fn(async () => {}),
  });
  const supervisor = service();
  const postgres = service();
  const api = service();
  const worker = service();
  const runtime = new NativeRuntime({
    origin: "http://127.0.0.1:45678",
    supervisor,
    postgres,
    migrate: async () => {},
    api,
    worker,
  });
  return { runtime, supervisor, api, postgres, worker };
}

describe("managed supervisor recovery", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("recovers an exit during API startup without restarting the other services", async () => {
    const { runtime, supervisor, api, postgres, worker } = fixture();
    api.start.mockImplementationOnce(async () => runtime.supervisorExited());
    await runtime.start();
    expect(runtime.supervisorStatus()).toBe("restarting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(runtime.supervisorStatus()).toBe("ready");
    expect(supervisor.start).toHaveBeenCalledTimes(2);
    for (const service of [postgres, api, worker]) {
      expect(service.start).toHaveBeenCalledTimes(1);
      expect(service.stop).not.toHaveBeenCalled();
    }
    await runtime.stop();
  });

  it("bounds exits during the initial start and every replacement start", async () => {
    const { runtime, supervisor } = fixture();
    supervisor.start.mockImplementation(async () => runtime.supervisorExited());
    await runtime.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(supervisor.start).toHaveBeenCalledTimes(4);
    expect(runtime.supervisorStatus()).toBe("unhealthy");
    await runtime.stop();
  });

  it("cancels a replacement in progress before shutting down", async () => {
    const { runtime, supervisor } = fixture();
    await runtime.start();
    supervisor.start.mockImplementationOnce(async (signal) => {
      await once(signal, "abort");
    });
    runtime.supervisorExited();
    await vi.advanceTimersByTimeAsync(1000);
    await runtime.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(supervisor.start).toHaveBeenCalledTimes(2);
    expect(runtime.status()).toBe("stopped");
    expect(runtime.supervisorStatus()).toBe("unhealthy");
  });

  it("cancels recovery if API startup fails", async () => {
    const { runtime, supervisor, api } = fixture();
    api.start.mockImplementationOnce(async () => {
      runtime.supervisorExited();
      throw new Error("API failed");
    });
    await expect(runtime.start()).rejects.toThrow("Native runtime could not start.");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(supervisor.start).toHaveBeenCalledTimes(1);
    expect(supervisor.stop).toHaveBeenCalledTimes(1);
  });
});
