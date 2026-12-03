import type { PhoneVerificationMessage, PhoneVerificationSender } from "@rakazo/adapter-kit";
import { getLogger } from "@rakazo/logging";

export interface LogPhoneVerificationSink {
  warn(message: string, meta?: Record<string, unknown>): void;
}

/**
 * Development and staging phone verification sender that writes one-time codes to the server log.
 * Never wired automatically in production; composition roots gate it behind explicit env flags.
 */
export class LogPhoneVerificationSender implements PhoneVerificationSender {
  private readonly sink: LogPhoneVerificationSink;

  constructor(sink?: LogPhoneVerificationSink) {
    this.sink = sink ?? getLogger();
  }

  describe() {
    return {
      id: "log",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: {
        channel: "log",
        logOnly: true,
      },
    };
  }

  async send(message: PhoneVerificationMessage): Promise<void> {
    this.sink.warn("phone verification code (log provider)", {
      phoneNumber: `***${message.phoneNumber.slice(-3)}`,
      ...(["development", "test", "staging"].includes(process.env.NODE_ENV ?? "") && {
        code: message.code,
      }),
      expiresInMinutes: message.expiresInMinutes,
      locale: message.locale ?? "vi",
    });
  }
}
