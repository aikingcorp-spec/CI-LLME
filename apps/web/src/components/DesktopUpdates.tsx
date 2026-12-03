import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { DesktopUpdateState } from "@rakazo/contracts";
import { Button, SectionHeading, toast } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { desktopBridge } from "../lib/platform/desktop";

function useDesktopUpdates() {
  const { t } = useLingui();
  const bridge = desktopBridge()?.update;
  const [state, setState] = useState<DesktopUpdateState | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmedCheck, setConfirmedCheck] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const revision = useRef(0);

  // Each finished read schedules the next one, two seconds on.
  const [nextRefresh, setNextRefresh] = useState<object | null>(null);
  async function refresh() {
    if (!bridge) return;
    const started = revision.current;
    try {
      const next = await bridge.state();
      if (started === revision.current && !pending.current) {
        setState((current) =>
          current &&
          Object.entries(next).every(
            ([key, value]) => current[key as keyof DesktopUpdateState] === value,
          )
            ? current
            : next,
        );
      }
    } catch {
      // A disappearing bridge during shutdown should not interrupt the app.
    } finally {
      setNextRefresh({});
    }
  }
  useEffect(() => {
    void refresh();
  }, [bridge]);
  useTimeout(() => void refresh(), bridge && nextRefresh ? 2_000 : null, nextRefresh);

  async function act(action: "check" | "install") {
    if (!bridge || pending.current) return;
    pending.current = true;
    revision.current++;
    setBusy(true);
    setError(null);
    if (action === "check") setConfirmedCheck(null);
    try {
      const next = await bridge[action]();
      setState(next);
      if (
        action === "check" &&
        next.phase === "idle" &&
        !next.message &&
        next.checkedAt !== state?.checkedAt
      ) {
        setConfirmedCheck(next.checkedAt);
      }
      if (next.phase === "error" || action === "install") {
        setError(next.message);
      }
    } catch {
      setError(t`Could not complete the update. Try again.`);
    } finally {
      revision.current++;
      pending.current = false;
      setBusy(false);
    }
  }
  return { state, busy, error, act, confirmedCheck };
}

const UpdatesContext = createContext<ReturnType<typeof useDesktopUpdates> | null>(null);

const DESKTOP_UPDATE_TOAST = "desktop-update";

export function DesktopUpdatesProvider({ children }: { children: ReactNode }) {
  const updates = useDesktopUpdates();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const { state, error } = updates;
  useEffect(() => {
    if (error) setDismissed(null);
  }, [error]);
  const prompt = Boolean(
    state &&
      (state.phase === "ready" || (error && state.availableVersion)) &&
      dismissed !== state.availableVersion,
  );
  // Keep the toast up while a retry runs, so a quick failure reuses it instead of racing
  // its dismissal.
  const [shown, setShown] = useState(false);
  const visible = prompt || (shown && updates.busy);
  useEffect(() => {
    setShown(visible);
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    // The app's Toaster renders inside this provider, so the toast reads live state from context.
    toast.custom(() => <DesktopUpdatePrompt onLater={setDismissed} />, {
      id: DESKTOP_UPDATE_TOAST,
      duration: Number.POSITIVE_INFINITY,
      dismissible: false,
    });
    return () => {
      toast.dismiss(DESKTOP_UPDATE_TOAST);
    };
  }, [visible]);
  return <UpdatesContext.Provider value={updates}>{children}</UpdatesContext.Provider>;
}

function DesktopUpdatePrompt({ onLater }: { onLater: (version: string | null) => void }) {
  const { t } = useLingui();
  const updates = useContext(UpdatesContext);
  if (!updates?.state) return null;
  const { state, busy, error, act } = updates;
  return (
    <aside
      aria-label={t`Desktop update`}
      className="w-full rounded-xl border border-border bg-card p-3 text-card-foreground shadow-lg"
    >
      <div className="flex items-center gap-2">
        <Button
          disabled={busy}
          onClick={() => void act(state.phase === "ready" ? "install" : "check")}
        >
          {state.phase === "ready" ? (
            <Trans>Restart to update</Trans>
          ) : (
            <Trans>Check for updates</Trans>
          )}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => onLater(state.availableVersion)}>
          <Trans>Later</Trans>
        </Button>
      </div>
      {error || state.message ? (
        <p role="status" className="mt-2 text-body">
          {error ?? state.message}
        </p>
      ) : null}
    </aside>
  );
}

export function useSidebarUpdate() {
  const updates = useContext(UpdatesContext);
  return {
    available: updates?.state?.phase === "ready",
    busy: updates?.busy ?? false,
    install: () => {
      void updates?.act("install");
    },
  };
}

export function DesktopUpdateSection() {
  const { i18n } = useLingui();
  const updates = useContext(UpdatesContext);
  if (!updates?.state) return null;
  const { state, busy, error, act, confirmedCheck } = updates;
  const ready = state.phase === "ready";
  const downloading = state.phase === "available" || state.phase === "downloading";
  const debianDownload =
    "debianDownload" in state && state.debianDownload === "https://vnbot.run/#tai-ve"
      ? state.debianDownload
      : null;
  return (
    <section
      data-testid="desktop-update-settings"
      className="mt-5 rounded-xl border border-border px-4 py-4"
    >
      <SectionHeading variant="heading">
        <Trans>Desktop app</Trans>
      </SectionHeading>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-body text-muted-foreground">v{state.currentVersion}</span>
        {debianDownload ? (
          <a className="text-body underline" href={debianDownload} target="_blank" rel="noreferrer">
            {i18n?.locale === "vi" ? "Tải bộ cài .deb" : <Trans>Download .deb installer</Trans>}
          </a>
        ) : (
          <Button
            variant="outline"
            disabled={busy || downloading || state.phase === "checking"}
            onClick={() => void act(ready ? "install" : "check")}
          >
            {ready ? (
              <Trans>Restart to update</Trans>
            ) : downloading ? (
              <Trans>Downloading…</Trans>
            ) : busy || state.phase === "checking" ? (
              <Trans>Checking…</Trans>
            ) : (
              <Trans>Check for updates</Trans>
            )}
          </Button>
        )}
      </div>
      <p role="status" className="mt-2 text-body text-muted-foreground">
        {error ??
          state.message ??
          (downloading ? (
            `${state.percent ?? 0}%`
          ) : state.phase === "idle" && confirmedCheck && state.checkedAt === confirmedCheck ? (
            <Trans>Up to date</Trans>
          ) : null)}
      </p>
      <DesktopDiagnostics />
    </section>
  );
}

function DesktopDiagnostics() {
  const { i18n, t } = useLingui();
  const bridge = desktopBridge();
  const diagnose = bridge && "diagnostics" in bridge && bridge.diagnostics;
  const [report, setReport] = useState<{
    api: unknown;
    database: unknown;
    worker: unknown;
    remote: unknown;
    supportText: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const vi = i18n?.locale === "vi";
  if (typeof diagnose !== "function") return null;

  async function check() {
    if (typeof diagnose !== "function" || checking) return;
    setChecking(true);
    try {
      const result: unknown = await diagnose(report !== null);
      if (
        result &&
        typeof result === "object" &&
        "api" in result &&
        "database" in result &&
        "worker" in result &&
        "remote" in result &&
        "supportText" in result &&
        typeof result.supportText === "string"
      ) {
        setReport({
          api: result.api,
          database: result.database,
          worker: result.worker,
          remote: result.remote,
          supportText: result.supportText,
        });
      } else {
        toast.error(t`Could not check VNBot. Try again.`);
      }
    } catch {
      toast.error(t`Could not check VNBot. Try again.`);
    } finally {
      setChecking(false);
    }
  }
  const label = (status: unknown) => {
    if (status === "up") return vi ? "Hoạt động" : t`Available`;
    if (status === "down") return vi ? "Gián đoạn" : t`Unavailable`;
    if (status === "restarting") return vi ? "Đang khởi động lại" : t`Restarting`;
    return vi ? "Chưa xác định" : t`Unknown`;
  };

  return (
    <div className="mt-3">
      <Button size="sm" variant="ghost" disabled={checking} onClick={() => void check()}>
        {checking
          ? vi
            ? "Đang kiểm tra…"
            : t`Checking…`
          : report
            ? vi
              ? "Thử lại"
              : t`Retry`
            : vi
              ? "Tự kiểm tra"
              : t`Self-diagnosis`}
      </Button>
      {report && (
        <>
          <dl
            className="grid grid-cols-2 gap-x-3 text-body text-muted-foreground"
            aria-live="polite"
          >
            <dt>{vi ? "Dịch vụ trên máy" : t`Local service`}</dt>
            <dd>{label(report.api)}</dd>
            <dt>{vi ? "Cơ sở dữ liệu" : t`Database`}</dt>
            <dd>{label(report.database)}</dd>
            <dt>{vi ? "Tác vụ nền" : t`Background worker`}</dt>
            <dd>{label(report.worker)}</dd>
            <dt>{vi ? "Mạng" : t`Network`}</dt>
            <dd>{label(report.remote)}</dd>
          </dl>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void bridge?.clipboard?.writeText(report.supportText).then(
                (copied) => {
                  if (copied)
                    toast.success(vi ? "Đã sao chép thông tin hỗ trợ." : t`Support info copied.`);
                  else
                    toast.error(
                      vi ? "Chưa sao chép được thông tin hỗ trợ." : t`Could not copy support info.`,
                    );
                },
                () => toast.error(t`Could not copy support info.`),
              );
            }}
          >
            {vi ? "Sao chép thông tin hỗ trợ" : t`Copy support info`}
          </Button>
        </>
      )}
    </div>
  );
}
