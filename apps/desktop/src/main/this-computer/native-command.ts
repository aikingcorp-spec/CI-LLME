import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { redactProcessLogChunk } from "../native-process.js";
import { smokeLog } from "../native-smoke.js";

export function runNativeCommand(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  options: { timeoutMs?: number; logFile?: string } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      {
        cwd,
        env,
        signal,
        timeout: options.timeoutMs ?? 120_000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          smokeLog(
            `RAKAZO_DESKTOP_SMOKE command=${path.basename(args[0] ?? executable)} ${redactProcessLogChunk(String(stderr || stdout || error.code || error.name)).slice(-8000)}`,
          );
        }
        const settle = () =>
          error
            ? reject(new Error("Native command failed.", { cause: error }))
            : resolve(stdout.trim());
        if (!options.logFile) return settle();
        // Without this file a customer's failed first start leaves nothing to diagnose.
        const outcome = error
          ? `\n[exit code=${error.code ?? "-"} signal=${error.signal ?? "-"} killed=${error.killed === true}]\n`
          : "\n[exit code=0]\n";
        writeFile(options.logFile, redactProcessLogChunk(`${stdout}${stderr}${outcome}`))
          .catch((logError: unknown) => {
            smokeLog(
              `RAKAZO_DESKTOP_SMOKE command-log=${logError instanceof Error ? logError.name : "unknown"}`,
            );
          })
          .finally(settle);
      },
    );
  });
}
