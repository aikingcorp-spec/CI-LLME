import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { LinkFavicons } from "@rakazo/chat-ui/web";
import { LinkFaviconsContext, RemoteImagesContext } from "@rakazo/chat-ui/web";
import { mobileMcpOAuthReturnUrl } from "@rakazo/contracts";
import { analyticsScreen } from "@rakazo/core";
import { Button } from "@rakazo/ui-web";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Link,
  matchPath,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { LoadingState } from "./components/ai/primitives";
import { SubscriptionGate, useCloudOffer } from "./components/billing/SubscriptionGate";
import { AiDataConsentPrompt } from "./components/call/AiDataConsentPrompt";
import { CallLayout } from "./components/call/CallLayout";
import { DesktopOnlyPage } from "./components/DesktopOnly";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LocalRemotePresence } from "./components/LocalRemotePresence";
import { MarkdownLinkPrompt } from "./components/messages/markdown-link-prompt";
import { PageLoading } from "./components/PageLoading";
import { RemoteFrameBridge } from "./components/RemoteFrameBridge";
import type { AppPlace } from "./lib/app-place";
import { AppPlaceContext, CHOOSE_PLACE_PATH, useAppPlace } from "./lib/app-place";
import { authClient } from "./lib/auth/auth";
import { rememberSignedIn } from "./lib/auth/returning-user";
import {
  holdAnonymousGate,
  holdUnreachableGate,
  sessionGate,
  sessionRetryDelayMs,
  showSessionUnavailable,
} from "./lib/auth/session-gate";
import {
  MCP_OAUTH_CALLBACK_PATH,
  newAccountDestination,
  planDestination,
  remoteEnterDestination,
  SLACK_INSTALL_CALLBACK_PATH,
  signInNext,
} from "./lib/auth/sign-in-next";
import { syncLogOutFailure, useSignOut } from "./lib/auth/sign-out";
import { completeSsoCallback, SSO_CALLBACK_PATH } from "./lib/auth/sso-flow";
import { syncWebLogoAvatarIdentity } from "./lib/bots/logo-avatar-activity";
import { syncCallIdentity } from "./lib/calls/call-session";
import { loadRemoteEntry } from "./lib/load-remote-entry";
import { analyticsSurface } from "./lib/platform/desktop";
import { identifyMonitoringUser } from "./lib/platform/monitoring";
import { markAfterPaint, markOnce } from "./lib/platform/performance";
import { lazyComponent } from "./lib/platform/preload-recovery";
import { remoteImagesPreference } from "./lib/preferences/remote-images-preference";
import { QueryUserProvider, setQueryUser, useQueryUserId } from "./lib/query/query";
import { rpc } from "./lib/query/rpc";
import { errorCode } from "./lib/query/user-error";
import { readRememberedCloud, rememberCloud } from "./lib/remembered-computer";
import { machinePath, remoteFramePage } from "./lib/remote-frame";
import { useRemotePortal } from "./lib/remote-portal-capability";
import { subscribeWebAppRefusal, webAppRefused } from "./lib/web-app-access";
import { IntegrationCallbackPage } from "./pages/integrations/IntegrationCallback";
import { ShellPage } from "./pages/Shell";

const RemoteMachinePage = lazyComponent(() =>
  import("./components/RemoteMachine").then((module) => module.RemoteMachinePage),
);
const DownloadsPage = lazyComponent(() =>
  import("./pages/Downloads").then((module) => module.DownloadsPage),
);
const IntegrationSetupPage = lazyComponent(() =>
  import("./pages/integrations/IntegrationSetup").then((module) => module.IntegrationSetupPage),
);
const McpOAuthCallbackPage = lazyComponent(() =>
  import("./pages/integrations/McpOAuthCallback").then((module) => module.McpOAuthCallbackPage),
);
const SlackInstallCallbackPage = lazyComponent(() =>
  import("./pages/integrations/SlackInstallCallback").then(
    (module) => module.SlackInstallCallbackPage,
  ),
);
const SharedPagePage = lazyComponent(() =>
  import("./pages/SharedPage").then((module) => module.SharedPagePage),
);
const WelcomePage = lazyComponent(() =>
  import("./pages/Welcome").then((module) => module.WelcomePage),
);
const PageReviewHost = lazyComponent(() =>
  import("./components/pages/PageReviewHost").then((module) => module.default),
);
// Only portal sites list computers, so the app itself does not load the list.
const RemotePortalPage = lazyComponent(() =>
  import("./components/RemotePortal").then((module) => module.RemotePortalPage),
);
const AuthPage = lazyComponent(() => import("./pages/auth/Auth").then((module) => module.AuthPage));
const PasswordResetPage = lazyComponent(() =>
  import("./pages/auth/Auth").then((module) => module.PasswordResetPage),
);
const OnboardingPage = lazyComponent(() =>
  import("./pages/onboarding/Onboarding").then((module) => module.OnboardingPage),
);
const NotFoundPage = lazyComponent(() =>
  import("./pages/NotFound").then((module) => module.NotFoundPage),
);
const ArtifactsPage = lazyComponent(() =>
  import("./pages/space/Artifacts").then((module) => module.ArtifactsPage),
);
const BoardPage = lazyComponent(() =>
  import("./pages/space/Board").then((module) => module.BoardPage),
);
const AdminPluginsPage = lazyComponent(() =>
  import("./pages/plugins/AdminPluginsPage").then((module) => module.AdminPluginsPage),
);
const AdminAccessPage = lazyComponent(() =>
  import("./pages/auth/AdminAccessPage").then((module) => module.AdminAccessPage),
);
const NavLinkPage = lazyComponent(() =>
  import("./pages/NavLinkPage").then((module) => module.NavLinkPage),
);
const InvitePage = lazyComponent(() =>
  import("./pages/auth/Invite").then((module) => module.InvitePage),
);
const JoinOrganizationPage = lazyComponent(() =>
  import("./pages/auth/JoinOrganization").then((module) => module.JoinOrganizationPage),
);
const BotSharePage = lazyComponent(() =>
  import("./pages/bot-share/BotSharePage").then((module) => module.BotSharePage),
);
const PrepaidPaymentPage = lazyComponent(() =>
  import("./pages/billing/PrepaidPaymentPage").then((module) => module.PrepaidPaymentPage),
);

function SsoCallbackPage() {
  useEffect(() => {
    completeSsoCallback();
  }, []);
  return null;
}

const REMOTE_JOIN_KEY = "rakazo-remote-join";

function enterFragment(hash: string): { ticket: string; invite?: string; next?: string } {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw.startsWith("ticket=")) return { ticket: raw };
  const params = new URLSearchParams(raw);
  const invite = params.get("invite");
  const next = params.get("next");
  return {
    ticket: params.get("ticket") ?? "",
    ...(invite ? { invite } : {}),
    ...(next && remoteFramePage(next) ? { next } : {}),
  };
}

function RemoteEnterPage() {
  const [{ ticket, invite, next }] = useState(() => enterFragment(window.location.hash));
  const [failed, setFailed] = useState(false);
  const destination = invite ? remoteEnterDestination(invite) : (next ?? "/app");
  const signInDestination =
    destination === "/app" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(destination)}`;
  useEffect(() => {
    const next = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, "", next);
    if (!ticket) {
      setFailed(true);
      return;
    }
    let active = true;
    void fetch("/api/auth/remote-enter", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ticket, ...(invite ? { invite } : {}) }),
    })
      .then((response) => {
        if (!active) return;
        if (response.ok) window.location.assign(destination);
        else setFailed(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  if (!failed) return <PageLoading />;
  return <RemoteAccessFailure signInDestination={signInDestination} />;
}

function RemoteAccessFailure({ signInDestination }: { signInDestination: string }) {
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut(signInDestination, setLogoutError);
  return (
    <div className="grid h-full place-items-center bg-background px-6 text-center">
      <div className="flex flex-col items-center">
        <p role="alert" className="text-body text-muted-foreground/80">
          <Trans>Something went wrong. Try again.</Trans>
        </p>
        <div className="mt-4 flex items-center gap-2">
          <Button variant="secondary" render={<a href={signInDestination} />}>
            <Trans>Open VNBot</Trans>
          </Button>
          <Button variant="ghost" disabled={signingOut} onClick={() => void logOut()}>
            <Trans>Log out</Trans>
          </Button>
        </div>
        {logoutError ? <p role="alert">{logoutError}</p> : null}
      </div>
    </div>
  );
}

function RemoteJoinPage() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const raw = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : (sessionStorage.getItem(REMOTE_JOIN_KEY) ?? "");
    window.history.replaceState(null, "", window.location.pathname);
    if (!raw) {
      setFailed(true);
      return;
    }
    sessionStorage.setItem(REMOTE_JOIN_KEY, raw);
    const params = new URLSearchParams(raw);
    const deviceId = params.get("device");
    const invite = params.get("invite");
    if (!deviceId) {
      setFailed(true);
      return;
    }
    void rpc.remoteHosts
      .enter({ deviceId })
      .then((result) => {
        if (!result.href) {
          setFailed(true);
          return;
        }
        sessionStorage.removeItem(REMOTE_JOIN_KEY);
        window.location.assign(
          `${machinePath(deviceId)}${invite ? `#${new URLSearchParams({ invite })}` : ""}`,
        );
      })
      .catch((error: unknown) => {
        if (errorCode(error) === "UNAUTHORIZED")
          window.location.assign(`/sign-in?next=${encodeURIComponent("/remote-join")}`);
        else setFailed(true);
      });
  }, []);
  return failed ? (
    <RemoteAccessFailure signInDestination="/sign-in?next=%2Fremote-join" />
  ) : (
    <PageLoading />
  );
}

function UnsignedInvite() {
  const { token = "" } = useParams();
  const [stay, setStay] = useState(false);
  useEffect(() => {
    let active = true;
    void loadRemoteEntry()
      .then((body) => {
        const deviceId =
          body && typeof body === "object" && "deviceId" in body
            ? Reflect.get(body, "deviceId")
            : "";
        const portalOrigin =
          body && typeof body === "object" && "portalOrigin" in body
            ? Reflect.get(body, "portalOrigin")
            : "";
        if (
          !deviceId ||
          !portalOrigin ||
          typeof deviceId !== "string" ||
          typeof portalOrigin !== "string" ||
          !token
        ) {
          if (active) setStay(true);
          return;
        }
        const hash = new URLSearchParams({ device: deviceId, invite: token }).toString();
        window.location.assign(`${portalOrigin}/remote-join#${hash}`);
      })
      .catch(() => {
        if (active) setStay(true);
      });
    return () => {
      active = false;
    };
  }, [token]);
  if (!stay) return null;
  return <Navigate to={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`} replace />;
}

// Link icons come from our API, which fetches and caches them; the browser never asks the site.
const linkFavicons: LinkFavicons = {
  load: (origin) => rpc.links.favicon({ origin }),
};

export function App() {
  const loadRemoteImages = remoteImagesPreference.use();
  return (
    <RemoteImagesContext.Provider value={loadRemoteImages}>
      <LinkFaviconsContext.Provider value={linkFavicons}>
        <ErrorBoundary fallback={<AppFailed />}>
          {window.location.pathname === SSO_CALLBACK_PATH ? (
            <SsoCallbackPage />
          ) : window.location.pathname === "/remote-enter" ? (
            <RemoteEnterPage />
          ) : window.location.pathname === "/remote-join" ? (
            <RemoteJoinPage />
          ) : window.location.pathname === "/integrations/callback" ? (
            <IntegrationCallbackPage />
          ) : (
            <SessionApp />
          )}
        </ErrorBoundary>
      </LinkFaviconsContext.Provider>
    </RemoteImagesContext.Provider>
  );
}

function ShellOrPortal() {
  const place = useAppPlace();
  if (place?.portal && !place.inCloud) return <RemotePortalPage cloud={place.cloud} />;
  return <ShellPage />;
}

const PORTAL_PATHS = ["/app", "/app/g/:groupId", "/app/:botId"];

function preferenceStore() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Signed-in app routes. On a portal deployment the account's computers open without a plan;
 * only the hosted app, offered beside them when the deployment bills, waits on billing.
 * Elsewhere every route waits on billing, as before.
 */
function AppAccessLayout() {
  const portal = useRemotePortal();
  const userId = useQueryUserId();
  const { pathname, search } = useLocation();
  const offer = useCloudOffer(portal === true);
  const [, setChoice] = useState(0);
  if (portal === null || offer === null) return <PageLoading />;
  const choosing = new URLSearchParams(search).get("choose") === "1";
  const origin = window.location.origin;
  const inCloud =
    portal &&
    offer !== false &&
    !choosing &&
    ((pathname === "/app" &&
      new URLSearchParams(search).has("plans") &&
      planDestination(new URLSearchParams(search)) !== null) ||
      readRememberedCloud(preferenceStore(), { userId, origin }));
  const place: AppPlace = {
    portal,
    inCloud,
    ...(portal && offer
      ? {
          cloud: {
            ...offer,
            open: () => {
              rememberCloud(preferenceStore(), { userId, origin });
              setChoice((value) => value + 1);
            },
          },
        }
      : {}),
  };
  const content = (
    <AppPlaceContext.Provider value={place}>
      <Outlet />
    </AppPlaceContext.Provider>
  );
  const onPortalPage = PORTAL_PATHS.some((path) => matchPath(path, pathname));
  if (portal && !inCloud && onPortalPage) return content;
  return (
    <SubscriptionGate
      fallback={<PageLoading />}
      paywallExit={
        portal ? (
          <Button
            variant="ghost"
            className="fixed top-4 left-4 z-10"
            render={<Link to={CHOOSE_PLACE_PATH} />}
          >
            <Trans>Danh sách máy</Trans>
          </Button>
        ) : undefined
      }
    >
      {content}
    </SubscriptionGate>
  );
}

const DESKTOP_ONLY_BYPASS_PATHS = [
  "/share/bot/:token",
  "/invite/:token",
  "/join/:invitationId",
  "/billing/pay/:orderId",
  "/tai-app",
  "/p/:slugToken",
  "/reset-password",
] as const;

export function allowsRefusedWebUserRoute(pathname: string): boolean {
  return DESKTOP_ONLY_BYPASS_PATHS.some((pattern) => matchPath(pattern, pathname) !== null);
}

function SessionApp() {
  const [searchParams] = useSearchParams();
  const next = signInNext(searchParams.get("next")) ?? planDestination(searchParams);
  const webAppIsRefused = useSyncExternalStore(subscribeWebAppRefusal, webAppRefused, () => false);
  const session = authClient.useSession();
  const { pathname, search } = useLocation();
  const screen = analyticsScreen(pathname);
  const analyticsUserId = session.data?.user.id;
  const lastScreen = useRef<string | undefined>(undefined);
  useEffect(() => {
    // A pending session is not a sign-out; startup already tagged the signed-in user.
    if (session.isPending) return;
    void identifyMonitoringUser(Boolean(analyticsUserId));
  }, [analyticsUserId, session.isPending]);
  useEffect(() => {
    if (!analyticsUserId) {
      lastScreen.current = undefined;
      return;
    }
    if (!screen) return;
    const key = `${analyticsUserId}:${screen}`;
    if (lastScreen.current === key) return;
    lastScreen.current = key;
    void Promise.resolve()
      .then(() => rpc.analytics.screen({ screen, surface: analyticsSurface() }))
      .catch(() => undefined);
  }, [analyticsUserId, screen]);
  const gate = sessionGate(session);
  useLayoutEffect(() => {
    if (gate !== "authenticated" && gate !== "anonymous") return;
    syncWebLogoAvatarIdentity(analyticsUserId ?? null);
    syncCallIdentity(analyticsUserId ?? null);
    syncLogOutFailure(gate === "authenticated");
    if (gate === "authenticated") rememberSignedIn();
  }, [gate, analyticsUserId]);
  useEffect(() => {
    if (gate === "authenticated" || gate === "anonymous") setQueryUser(analyticsUserId ?? null);
  }, [gate, analyticsUserId]);
  const [holdingUnreachable, setHoldingUnreachable] = useState(false);
  const nextHolding = holdUnreachableGate(gate, holdingUnreachable);
  if (nextHolding !== holdingUnreachable) setHoldingUnreachable(nextHolding);
  const [holdingAnonymous, setHoldingAnonymous] = useState(false);
  const nextHoldingAnonymous = holdAnonymousGate(gate, holdingAnonymous);
  if (nextHoldingAnonymous !== holdingAnonymous) setHoldingAnonymous(nextHoldingAnonymous);

  useLayoutEffect(() => {
    if (session.isPending) return;
    markOnce("rk:renderer:session-committed");
    markAfterPaint("rk:renderer:session-painted");
  }, [session.isPending]);

  if (showSessionUnavailable(gate, nextHolding)) {
    return <SessionUnavailable refetch={session.refetch} />;
  }
  if (gate === "loading" && !nextHoldingAnonymous) {
    return <PageLoading data-rakazo-app-state="session-pending" />;
  }

  const user = session.data?.user;
  if (user && webAppIsRefused && !allowsRefusedWebUserRoute(pathname)) {
    return <DesktopOnlyPage />;
  }
  return (
    <QueryUserProvider value={user?.id ?? null}>
      <RemoteFrameBridge authenticated={Boolean(user)} />
      <AiDataConsentPrompt key={user?.id ?? "anonymous"} />
      <MarkdownLinkPrompt>
        <div className="h-full" data-rakazo-app-state="ready">
          {user ? <LocalRemotePresence /> : null}
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/" element={user ? <Navigate to="/app" replace /> : <WelcomePage />} />
              {["/sign-in", "/sign-in/email"].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    user ? (
                      <Navigate to={next ?? "/app"} replace />
                    ) : (
                      <AuthPage key={path} mode="in" />
                    )
                  }
                />
              ))}
              {["/sign-up", "/sign-up/email"].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    user ? (
                      <Navigate to={newAccountDestination(next)} replace />
                    ) : (
                      <AuthPage key={path} mode="up" />
                    )
                  }
                />
              ))}
              <Route
                path="/forgot-password"
                element={
                  user ? <Navigate to="/app" replace /> : <AuthPage key="forgot" mode="forgot" />
                }
              />
              <Route path="/reset-password" element={<PasswordResetPage />} />
              <Route path="/p/:slugToken" element={<SharedPagePage />} />
              <Route
                path="/review/:pageId?"
                element={
                  user ? (
                    <PageReviewHost />
                  ) : (
                    <Navigate to={`/sign-in?next=${encodeURIComponent(pathname)}`} replace />
                  )
                }
              />
              <Route
                path={MCP_OAUTH_CALLBACK_PATH}
                element={
                  // A sign-in the mobile app started goes back to the app, signed in here or not.
                  user || mobileMcpOAuthReturnUrl(new URLSearchParams(search)) ? (
                    <McpOAuthCallbackPage />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                path={SLACK_INSTALL_CALLBACK_PATH}
                element={
                  user ? (
                    <SlackInstallCallbackPage />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                path="/integrations/setup"
                element={
                  user ? (
                    <IntegrationSetupPage />
                  ) : (
                    <Navigate to="/sign-in?next=/integrations/setup" replace />
                  )
                }
              />
              <Route
                path="/admin/plugins"
                element={
                  user ? (
                    <AdminPluginsPage />
                  ) : (
                    <Navigate to="/sign-in?next=/admin/plugins" replace />
                  )
                }
              />
              <Route path="/invite/:token" element={user ? <InvitePage /> : <UnsignedInvite />} />
              <Route
                path="/share/bot/:token"
                element={
                  user ? (
                    <BotSharePage />
                  ) : (
                    <Navigate to={`/sign-in?next=${encodeURIComponent(pathname)}`} replace />
                  )
                }
              />
              {/* Sign-in returns here inside the app; the first load is handled above. */}
              <Route path="/remote-join" element={<RemoteJoinPage />} />
              <Route
                path="/tai-app"
                element={
                  user ? <DownloadsPage /> : <Navigate to="/sign-in?next=%2Ftai-app" replace />
                }
              />
              <Route
                path="/join/:invitationId"
                element={
                  user ? (
                    <JoinOrganizationPage />
                  ) : (
                    <Navigate to={`/sign-in?next=${encodeURIComponent(pathname)}`} replace />
                  )
                }
              />
              <Route
                path="/m/:deviceId/*"
                element={
                  user ? (
                    <RemoteMachinePage />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(pathname + search)}`}
                      replace
                    />
                  )
                }
              />
              <Route
                path="/admin/access"
                element={
                  user ? <AdminAccessPage /> : <Navigate to="/sign-in?next=/admin/access" replace />
                }
              />
              <Route
                path="/billing/pay/:orderId"
                element={
                  user ? (
                    <PrepaidPaymentPage />
                  ) : (
                    <Navigate to={`/sign-in?next=${encodeURIComponent(pathname)}`} replace />
                  )
                }
              />
              <Route
                element={
                  user ? (
                    <AppAccessLayout />
                  ) : (
                    <Navigate
                      to={`/sign-in?next=${encodeURIComponent(signInNext(pathname + search) ?? (pathname === "/app" ? planDestination(searchParams) : null) ?? pathname)}`}
                      replace
                    />
                  )
                }
              >
                <Route path="/app" element={<ShellOrPortal />} />
                <Route path="/app/g/:groupId" element={<ShellOrPortal />} />
                <Route path="/app/:botId" element={<ShellOrPortal />} />
                <Route element={<CallLayout />}>
                  <Route path="/onboarding/:step?" element={<OnboardingPage />} />
                  <Route path="/app/artifacts" element={<ArtifactsPage />} />
                  <Route path="/app/artifacts/:artifactId" element={<ArtifactsPage />} />
                  <Route path="/app/board" element={<BoardPage />} />
                  <Route path="/app/x/:linkId" element={<NavLinkPage />} />
                </Route>
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </div>
      </MarkdownLinkPrompt>
    </QueryUserProvider>
  );
}

/**
 * A session lookup that never reached the server is not a sign-out, so the app
 * waits and retries here instead of routing to sign-in and stranding a signed-in
 * user. Better Auth only polls once a session exists, so the retry lives here.
 */
function SessionUnavailable({ refetch }: { refetch: () => Promise<void> }) {
  const { t } = useLingui();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", setLogoutError);
  // Each retry is a new object, so a lookup that answers after Retry now cannot advance it.
  const [retry, setRetry] = useState({ attempt: 0, delay: sessionRetryDelayMs(0) });
  useTimeout(
    () => {
      const started = retry;
      void refetch().finally(() =>
        setRetry((current) =>
          current === started
            ? { attempt: started.attempt + 1, delay: sessionRetryDelayMs(started.attempt + 1) }
            : current,
        ),
      );
    },
    retry.delay,
    retry,
  );

  return (
    <div className="grid h-full place-items-center bg-background px-6 text-center">
      <div className="flex flex-col items-center">
        <LoadingState label={t`Reconnecting`} />
        <p className="mt-3 text-body text-muted-foreground/80">
          <Trans>Can&apos;t reach the server.</Trans>
        </p>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => setRetry({ attempt: 0, delay: 0 })}>
            <Trans>Retry now</Trans>
          </Button>
          <Button variant="ghost" disabled={signingOut} onClick={() => void logOut()}>
            <Trans>Log out</Trans>
          </Button>
        </div>
        {logoutError ? (
          <p role="alert" className="mt-3 text-body-sm text-destructive">
            {logoutError}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Last resort for a render failure no inner boundary caught: offer a reload instead of a blank page. */
function AppFailed() {
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", setLogoutError);
  return (
    <div
      className="grid h-full place-items-center bg-background px-6 text-center"
      data-rakazo-app-state="failed"
    >
      <div className="flex flex-col items-center">
        <p className="text-body text-muted-foreground/80">
          <Trans>Something went wrong. Try again.</Trans>
        </p>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => window.location.reload()}>
            <Trans>Refresh</Trans>
          </Button>
          <Button variant="ghost" disabled={signingOut} onClick={() => void logOut()}>
            <Trans>Log out</Trans>
          </Button>
        </div>
        {logoutError ? (
          <p role="alert" className="mt-3 text-body-sm text-destructive">
            {logoutError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
