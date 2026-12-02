import { Trans, useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import { isBillingUnavailable } from "@rakazo/i18n/user-error";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from "@rakazo/ui-web";
import { Phone } from "lucide-react";
import { useState } from "react";
import { useSave } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";

function retryAfterSeconds(error: Error | null) {
  const data = error && "data" in error && error.data;
  return data &&
    typeof data === "object" &&
    "retryAfterSeconds" in data &&
    typeof data.retryAfterSeconds === "number"
    ? data.retryAfterSeconds
    : 0;
}

export function PhoneTrialTerms({ trialDays }: { trialDays: number }) {
  return (
    <Trans>
      The {trialDays}-day Starter trial includes about 10 hours of bot work on a small bot computer.
      Verify your phone number through Zalo. No card needed.
    </Trans>
  );
}

export function PhoneTrialDialog({
  open,
  onOpenChange,
  trialDays,
  client,
  onGranted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trialDays: number;
  client: RpcClient;
  onGranted: () => void;
}) {
  const { t } = useLingui();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [resendAt, setResendAt] = useState<number | null>(null);

  const [retryAt, setRetryAt] = useState(0);
  const now = useNow(open && Math.max(retryAt, resendAt ?? 0) > Date.now() ? 1000 : null);
  const secondsLeft = resendAt !== null ? Math.max(0, Math.ceil((resendAt - now) / 1000)) : 0;

  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  function waitForRetry(error: Error) {
    const seconds = retryAfterSeconds(error);
    if (seconds > 0) setRetryAt(Date.now() + seconds * 1000);
  }
  const verifySave = useSave({
    save: (input: { phone: string; code: string }) => client.billing.verifyTrialCode(input),
    onFailed: waitForRetry,
    onSaved: () => {
      onOpenChange(false);
      onGranted();
    },
  });

  const requestSave = useSave({
    save: (targetPhone: string) => client.billing.requestTrialCode({ phone: targetPhone }),
    onFailed: waitForRetry,
    onSaved: (result) => {
      setResendAt(Date.now() + result.resendAfterSeconds * 1000);
      setStep("code");
      setCode("");
      verifySave.reset();
    },
  });

  const pending = requestSave.pending || verifySave.pending;
  const unavailable =
    isBillingUnavailable(requestSave.error) || isBillingUnavailable(verifySave.error);
  const countdown = retrySeconds > 0 ? t`Try again in ${retrySeconds}s.` : null;
  const phoneError =
    countdown ??
    (requestSave.error && !retryAfterSeconds(requestSave.error)
      ? errorText(requestSave.error, t`Could not send verification code`)
      : null);
  const codeError =
    countdown ??
    (verifySave.error && !retryAfterSeconds(verifySave.error)
      ? errorText(verifySave.error, t`Verification code is invalid or expired`)
      : phoneError);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Phone aria-hidden className="size-4 text-primary" />
            {unavailable ? (
              <Trans>Billing is not available yet</Trans>
            ) : (
              <Trans>Start {trialDays}-day free trial</Trans>
            )}
          </DialogTitle>
          <DialogDescription>
            {unavailable ? null : step === "phone" ? (
              <PhoneTrialTerms trialDays={trialDays} />
            ) : (
              <Trans>Enter the 6-digit code sent to {phone.trim()}.</Trans>
            )}
          </DialogDescription>
        </DialogHeader>

        {unavailable ? null : step === "phone" ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!retrySeconds) requestSave.run(phone.trim());
            }}
          >
            <div className="space-y-1.5">
              <label
                htmlFor="trial-phone-input"
                className="text-body-sm font-medium text-foreground"
              >
                <Trans>Phone number</Trans>
              </label>
              <Input
                id="trial-phone-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0912 345 678"
                value={phone}
                disabled={pending}
                onChange={(event) => {
                  setPhone(event.target.value);
                  requestSave.reset();
                }}
                required
              />
            </div>
            {phoneError ? (
              <p role="alert" className="text-body-sm text-destructive">
                {phoneError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => onOpenChange(false)}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type="submit"
                disabled={pending || retrySeconds > 0 || phone.trim().length < 9}
              >
                {requestSave.pending ? <Trans>Sending…</Trans> : <Trans>Send code</Trans>}
              </Button>
            </div>
          </form>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!retrySeconds) verifySave.run({ phone: phone.trim(), code: code.trim() });
            }}
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="trial-code-input"
                  className="text-body-sm font-medium text-foreground"
                >
                  <Trans>Verification code</Trans>
                </label>
                <button
                  type="button"
                  className="text-body-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  disabled={pending}
                  onClick={() => {
                    setStep("phone");
                    requestSave.reset();
                    verifySave.reset();
                  }}
                >
                  <Trans>Change number</Trans>
                </button>
              </div>
              <Input
                id="trial-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                className="font-mono text-center tracking-widest"
                value={code}
                disabled={pending}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                  verifySave.reset();
                }}
                required
              />
            </div>
            {codeError ? (
              <p role="alert" className="text-body-sm text-destructive">
                {codeError}
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending || retrySeconds > 0 || secondsLeft > 0}
                onClick={() => requestSave.run(phone.trim())}
              >
                {secondsLeft > 0 ? (
                  <Trans>Resend in {secondsLeft}s</Trans>
                ) : (
                  <Trans>Resend code</Trans>
                )}
              </Button>
              <Button
                type="submit"
                disabled={pending || retrySeconds > 0 || code.trim().length !== 6}
              >
                {verifySave.pending ? <Trans>Verifying…</Trans> : <Trans>Activate trial</Trans>}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
