import type { RunErrorKind } from "../runs/runs.js";

/**
 * What is wrong with the details given for a provider or server connection, or with how that
 * server answered a check. The message is written for the person setting the connection up.
 */
export class ConnectionSetupError extends Error {
  readonly code: RunErrorKind | "timeout" | undefined;
  constructor(
    message: string,
    options?: ErrorOptions & { code?: RunErrorKind | "timeout" | undefined },
  ) {
    super(message, options);
    this.code = options?.code;
    this.name = "ConnectionSetupError";
  }
}
