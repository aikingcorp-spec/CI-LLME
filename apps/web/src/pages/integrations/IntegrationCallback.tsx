import { Trans } from "@lingui/react/macro";
import { useEffect } from "react";
import { reportAppDenial } from "../../lib/integrations/app-authorization";

export function IntegrationCallbackPage() {
  useEffect(() => {
    // The original app verifies the connection with the backend. This window
    // only finishes the browser flow, including when OAuth has severed opener.
    const query = new URLSearchParams(window.location.search);
    if (query.get("error") === "access_denied" || query.get("status") === "failed") {
      const attempt = query.get("attempt");
      if (attempt) reportAppDenial(attempt);
    }
    window.close();
  }, []);

  return (
    <div className="grid min-h-screen place-items-center bg-background p-6 text-center text-muted-foreground">
      <p>
        <Trans>You can close this window.</Trans>
      </p>
    </div>
  );
}
