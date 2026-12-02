import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { useEffect, useState } from "react";
import { fetchAuthCapabilities } from "../lib/auth/auth-capabilities";
import { useSignOut } from "../lib/auth/sign-out";
import { VNBOT_COMMUNITY_URL, VNBOT_SUPPORT_URL, vnbotDownloadUrl } from "../lib/vnbot-links";
import { VnbotWordmark } from "./VnbotWordmark";

/** Account without a Cloud plan signed in to the hosted web app, which only Cloud plans use. */
export function DesktopOnlyPage() {
  const { i18n } = useLingui();
  const locale = i18n?.locale ?? "vi";
  const downloadHref = vnbotDownloadUrl(locale);
  const [billingEnabled, setBillingEnabled] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", setLogoutError);
  useEffect(() => {
    let active = true;
    void fetchAuthCapabilities()
      .then((capabilities) => {
        if (active) setBillingEnabled(Boolean(capabilities.billing));
      })
      .catch(() => {
        // Keep the default coming-soon guidance when capabilities cannot be read.
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className="grid h-full place-items-center bg-background px-6 text-center text-foreground">
      <div className="flex w-[480px] max-w-full flex-col items-center">
        <VnbotWordmark variant="wordmark" className="h-8 w-auto sm:h-9" />
        <h1 className="mt-7 text-heading2 text-balance">
          <Trans>Use VNBot on your computer</Trans>
        </h1>
        <p className="mt-3 text-body text-pretty text-muted-foreground">
          <Trans>
            An account without a Cloud plan runs in the VNBot desktop app on your computer, not in
            the hosted web workspace.
          </Trans>
        </p>
        {!billingEnabled ? (
          <p className="mt-2 text-body-sm text-pretty text-muted-foreground">
            <Trans>
              VNBot Cloud is coming soon. Download the free VNBot Desktop app for Windows, macOS,
              and Linux to start right away.
            </Trans>
          </p>
        ) : null}
        <Button className="mt-8" render={<a href={downloadHref} />}>
          <Trans>Download VNBot</Trans>
        </Button>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Button variant="secondary" onClick={() => window.location.reload()}>
            <Trans>Retry</Trans>
          </Button>
          <Button variant="ghost" render={<a href={VNBOT_SUPPORT_URL} />}>
            <Trans>Support</Trans>
          </Button>
          <Button
            variant="ghost"
            render={<a href={VNBOT_COMMUNITY_URL} rel="noopener noreferrer" />}
          >
            <Trans>Zalo community</Trans>
          </Button>
          <Button variant="ghost" disabled={signingOut} onClick={() => void logOut()}>
            <Trans>Log out</Trans>
          </Button>
        </div>
        {logoutError ? (
          <p role="alert" className="mt-3 text-body text-destructive">
            {logoutError}
          </p>
        ) : null}
      </div>
    </main>
  );
}
