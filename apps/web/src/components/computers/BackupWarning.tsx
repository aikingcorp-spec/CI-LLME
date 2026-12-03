import { Trans } from "@lingui/react/macro";
import type { ComputerStatus } from "@rakazo/contracts";
export function BackupWarning({
  backup,
}: {
  backup: NonNullable<ComputerStatus["backupWarning"]>;
}) {
  const quantity = (n: number) =>
    backup.reason === "bytes"
      ? `${(n / 1024 ** 3).toLocaleString("vi-VN", { maximumFractionDigits: 3 })} GiB`
      : `${n.toLocaleString("vi-VN")} file`;
  const limit = quantity(backup.limit);
  const size = backup.size == null ? undefined : quantity(backup.size);
  return (
    <p role="status" className="mt-2 text-body text-warning">
      {size ? (
        <Trans>
          Máy bot chưa được sao lưu ({size} / giới hạn {limit}).
        </Trans>
      ) : (
        <Trans>Máy bot chưa được sao lưu vì vượt giới hạn {limit}.</Trans>
      )}{" "}
      <Trans>Xóa bớt file trong máy bot để sao lưu lại.</Trans>
    </p>
  );
}
