import { Trans, useLingui } from "@lingui/react/macro";
import type { Me } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@rakazo/ui-web";
import { useEffect, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { sandboxCheckFailureMessage } from "../../lib/computers/computer-sandbox";
import { desktopBridge } from "../../lib/platform/desktop";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";
import { useEventListener } from "../../lib/use-event-listener";

export function HostComputerPrompt({
  initialMe,
  onMeUpdated,
}: {
  initialMe?: Me;
  onMeUpdated?: (me: Me) => void;
}) {
  const desktop = desktopBridge();
  const [activeMe, setActiveMe] = useState<Me | undefined>(initialMe);
  const [configuring, setConfiguring] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(
    () =>
      desktop?.computer?.onConfigure(() => {
        void rpc
          .me()
          .then((me) => {
            setActiveMe(me);
            if (me.canChooseHostComputer) {
              setConfiguring(me.computerHost != null);
              setOpen(true);
            }
          })
          .catch(() => undefined);
      }),
    [desktop],
  );

  useEffect(() => {
    setActiveMe(initialMe);
    if (
      desktop &&
      initialMe?.canChooseHostComputer &&
      initialMe.computerHostRequested &&
      !initialMe.computerHost
    ) {
      setConfiguring(false);
      setOpen(true);
    } else {
      setOpen(false);
    }
  }, [desktop, initialMe]);
  // Each opening mounts a fresh dialog, so nothing from an earlier attempt shows in it.
  if (!open) return null;
  return (
    <HostComputerDialog
      configuring={configuring}
      activeMe={activeMe}
      onActiveMeChange={setActiveMe}
      onClose={() => setOpen(false)}
      onMeUpdated={onMeUpdated}
    />
  );
}

export function HostComputerDialog({
  configuring,
  activeMe,
  onActiveMeChange,
  onClose,
  onMeUpdated,
}: {
  configuring: boolean;
  activeMe?: Me;
  onActiveMeChange: (me: Me) => void;
  onClose: () => void;
  onMeUpdated?: (me: Me) => void;
}) {
  const { t } = useLingui();
  const desktop = desktopBridge();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<"this-mac" | "docker" | "cloud" | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  useEventListener(window, "online", () => setOnline(true));
  useEventListener(window, "offline", () => setOnline(false));
  const choice = useSave({
    // Resolves false when the person declined access, which leaves the choice open.
    save: async (computerHost: "docker" | "this-mac" | "cloud", client) => {
      if (computerHost === "cloud") {
        if (!navigator.onLine || !desktop?.server)
          throw new Error(t`Cần kết nối mạng để dùng VNBot Cloud.`);
        await desktop.server.change("cloud");
        return configuring;
      }
      if (!desktop?.computer?.managesHostChoice)
        throw new Error(t`Hãy cập nhật ứng dụng để đổi chế độ.`);
      if (computerHost === "this-mac") {
        if (!(await desktop.computer.requestAccess())) return false;
      } else {
        await desktop.computer.revokeAccess("switch-mode");
        if (desktop.platform !== "linux" && activeMe?.sandboxFallbackReason === "runtime-stopped")
          await desktop.computer.retryIsolation?.();
      }
      try {
        const updated = await client.me();
        onActiveMeChange(updated);
        onMeUpdated?.(updated);
      } catch {
        // The choice is already saved. A failed refresh must not look like a failed save.
      }
      return true;
    },
    onSaved: (chosen) => {
      if (chosen) onClose();
    },
  });
  const pending = choice.pending;
  async function refreshChoiceState() {
    setChecking(true);
    setError(null);
    choice.reset();
    try {
      const me = await rpc.me();
      onActiveMeChange(me);
      onMeUpdated?.(me);
      if (!me.canChooseHostComputer || me.computerHost != null) {
        onClose();
      }
    } catch (err) {
      setError(sandboxCheckFailureMessage(err));
    } finally {
      setChecking(false);
    }
  }

  function choose(computerHost: "docker" | "this-mac" | "cloud") {
    setError(null);
    if (configuring || computerHost === "cloud") setSelection(computerHost);
    else choice.run(computerHost);
  }

  const shownError = choice.error ? errorText(choice.error, t`Không lưu được chế độ`) : error;
  const linux = desktop?.platform === "linux";

  const busy = pending || checking;

  // The choice is required, so the dialog stays open until one is saved.
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        // A choice still saving would land after one made in the next opening, so it holds the dialog.
        if (configuring && !next && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={configuring}
        className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-[440px]"
      >
        <DialogHeader>
          <DialogTitle>
            <Trans>Bot làm việc ở đâu?</Trans>
          </DialogTitle>
          {selection && (
            <DialogDescription>
              {selection === "cloud" ? (
                <Trans>Bot và cuộc trò chuyện trên máy này không tự chuyển lên VNBot Cloud.</Trans>
              ) : (
                <Trans>File bot đã làm ở chế độ cũ vẫn ở đó, chế độ mới bắt đầu trống.</Trans>
              )}
            </DialogDescription>
          )}
        </DialogHeader>
        {selection ? (
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setSelection(null);
                choice.reset();
              }}
            >
              <Trans>Hủy</Trans>
            </Button>
            <Button
              disabled={busy || (selection === "cloud" && !online)}
              onClick={() => {
                choice.run(selection);
                setSelection(null);
              }}
            >
              <Trans>Xác nhận</Trans>
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {(
              [
                [
                  "this-mac",
                  t`Tiện lợi`,
                  t`Bot dùng file và ứng dụng ngay trên máy của bạn. Không cần cài thêm.`,
                  !linux,
                ],
                [
                  "docker",
                  t`Bảo mật dữ liệu`,
                  t`Bot làm việc trong máy bot riêng, không truy cập file của bạn. Cần Docker và khoảng 3 GB ổ trống. Nên có 8 GB RAM, máy bot dùng tối đa 2 GB RAM.`,
                  linux,
                ],
                [
                  "cloud",
                  t`VNBot Cloud`,
                  online
                    ? t`Cần gói VNBot Cloud. Bot vẫn làm việc trên máy bot đám mây khi bạn tắt máy.`
                    : t`Cần kết nối mạng để dùng VNBot Cloud.`,
                  false,
                ],
              ] as const
            ).map(([id, title, description, recommended]) => (
              <Button
                key={id}
                aria-label={title}
                variant={id === "cloud" ? "secondary" : "outline"}
                disabled={busy || (id === "cloud" && !online)}
                className="h-auto flex-col items-start gap-1 whitespace-normal px-4 py-3 text-left"
                onClick={() => choose(id)}
              >
                <span>
                  {title}{" "}
                  {recommended && (
                    <small className="rounded bg-muted px-1">
                      <Trans>Khuyên dùng</Trans>
                    </small>
                  )}
                </span>
                <span className="text-body-sm font-normal">{description}</span>
              </Button>
            ))}
            <ReadinessHelp reason={activeMe?.sandboxFallbackReason} />
          </div>
        )}
        {shownError && <p role="alert">{shownError}</p>}
        {shownError ? (
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void refreshChoiceState()}
            >
              {checking ? <Trans>Đang kiểm tra…</Trans> : <Trans>Thử lại</Trans>}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function ReadinessHelp({ reason }: { reason: Me["sandboxFallbackReason"] }) {
  const retry = desktopBridge()?.computer?.retryIsolation;
  if (!reason) return null;
  return (
    <div role="status">
      <strong>
        <Trans>Máy bot chưa sẵn sàng</Trans>
      </strong>{" "}
      {reason === "runtime-missing" ? (
        <>
          <Trans>Máy chưa cài Docker.</Trans>{" "}
          {desktopBridge()?.platform === "linux" && (
            <p>
              <Trans>Trên Ubuntu hoặc Debian, chạy lệnh sau.</Trans>{" "}
              <code>sudo apt update &amp;&amp; sudo apt install docker.io</code>
            </p>
          )}
          <a
            href="https://docs.docker.com/get-started/get-docker/"
            target="_blank"
            rel="noreferrer"
          >
            <Trans>Hướng dẫn cài Docker</Trans>
          </a>
        </>
      ) : reason === "runtime-stopped" ? (
        desktopBridge()?.platform === "linux" ? (
          <Trans>Ứng dụng đã thử khởi động Docker. Hãy mở Docker rồi khởi động lại ứng dụng.</Trans>
        ) : (
          <Trans>Docker đang tắt.</Trans>
        )
      ) : reason === "runtime-permission-denied" && desktopBridge()?.platform !== "linux" ? (
        <Trans>Tài khoản chưa có quyền dùng Docker Desktop.</Trans>
      ) : reason === "runtime-permission-denied" ? (
        <>
          <Trans>
            Tài khoản chưa có quyền dùng Docker. Chạy lệnh sau, đăng xuất, đăng nhập lại rồi khởi
            động lại ứng dụng.
          </Trans>{" "}
          <code>sudo usermod -aG docker "$USER"</code>
        </>
      ) : reason === "platform-unavailable" ? (
        <Trans>Phiên bản này chưa hỗ trợ máy bot riêng trên hệ điều hành này.</Trans>
      ) : reason === "low-disk" ? (
        <Trans>Cần khoảng 3 GB ổ trống cho máy bot.</Trans>
      ) : (
        <Trans>Không khởi động được dịch vụ máy bot. Hãy khởi động lại ứng dụng.</Trans>
      )}
      {retry && reason !== "platform-unavailable" && (
        <Button variant="outline" size="sm" onClick={() => void retry()}>
          <Trans>Khởi động lại và thử lại</Trans>
        </Button>
      )}
    </div>
  );
}

export function ComputerModeSetting({ me, onUpdated }: { me?: Me; onUpdated: (me: Me) => void }) {
  const [open, setOpen] = useState(false);
  const { t } = useLingui();
  if (!me?.canChooseHostComputer || !desktopBridge()?.computer?.managesHostChoice) return null;
  const label =
    me.computerHost === "this-mac"
      ? t`Tiện lợi`
      : me.computerHost === "docker"
        ? t`Bảo mật dữ liệu`
        : t`Chưa chọn`;
  return (
    <SettingsGroup>
      <SettingsRow
        label={<Trans>Bot làm việc ở: {label}</Trans>}
        control={
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            <Trans>Đổi</Trans>
          </Button>
        }
      />
      {open && (
        <HostComputerDialog
          configuring
          activeMe={me}
          onActiveMeChange={onUpdated}
          onClose={() => setOpen(false)}
        />
      )}
    </SettingsGroup>
  );
}

export function ComputerModeNotice({ me }: { me?: Me }) {
  const [dismissed, setDismissed] = useState(false);
  const queries = useSpaceQueries();
  const dismiss = useSave({
    save: (_, client) => client.dismissComputerModeNotice(),
    stale: [queries.me.queryKey()],
    onSaved: () => setDismissed(true),
  });
  if (me?.memberComputerDisabled)
    return (
      <p>
        <Trans>Máy bot chưa bật, nhờ chủ máy chọn Bảo mật dữ liệu</Trans>
      </p>
    );
  if (me?.sandboxFallbackReason && (me.computerHost === "docker" || !me.canChooseHostComputer))
    return <ReadinessHelp reason={me.sandboxFallbackReason} />;
  if (
    dismissed ||
    !me?.computerModeNoticePending ||
    me.computerHost !== "this-mac" ||
    !me.canChooseHostComputer ||
    !desktopBridge()
  )
    return null;
  return (
    <p className="text-body-sm text-muted-foreground">
      <Trans>Bạn có thể chọn Bảo mật dữ liệu trong Cài đặt → Chung.</Trans>{" "}
      <Button size="sm" variant="ghost" disabled={dismiss.pending} onClick={() => dismiss.run()}>
        <Trans>Ẩn</Trans>
      </Button>
    </p>
  );
}
