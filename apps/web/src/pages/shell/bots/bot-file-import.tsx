import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, BotFile, BotSharePreviewItem } from "@rakazo/contracts";
import { BOT_FILE_MAX_BYTES, BotFileSchema } from "@rakazo/contracts";
import { newClientId } from "@rakazo/core";
import { BotAvatar, Button, SectionHeading } from "@rakazo/ui-web";
import { useRef, useState } from "react";
import { SnapshotContent } from "../../../components/bot-shares/snapshot-content";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { useSpaceRpc } from "../../../lib/query/space-rpc";
import { errorText } from "../../../lib/query/user-error";

type Actions = { onCreated: (bot: Bot) => void; onCreating: (creating: boolean) => void };

export function BotFileImport(actions: Actions) {
  const { t } = useLingui();
  const [review, setReview] = useState<{ file: BotFile; preview: BotSharePreviewItem } | null>(
    null,
  );
  const rpc = useSpaceRpc();
  const [error, setError] = useState("");
  const read = useRef(0);
  const [inputKey, setInputKey] = useState(0);
  function reset() {
    void select(undefined);
    setInputKey((key) => key + 1);
  }
  async function select(input: File | undefined) {
    const current = ++read.current;
    setReview(null);
    setError("");
    if (!input) return;
    if (input.size > BOT_FILE_MAX_BYTES) {
      setError(t`File bot quá lớn.`);
      return;
    }
    try {
      const parsed = BotFileSchema.safeParse(JSON.parse(await input.text()));
      if (current !== read.current) return;
      if (parsed.success) {
        const file = parsed.data;
        const snapshot = file.snapshot;
        const preview =
          snapshot.version === 2 &&
          (snapshot.official || snapshot.plugins?.length || snapshot.skills.some((s) => s.basedOn))
            ? await rpc.botShares.previewFile({ file })
            : snapshot;
        if (current === read.current) setReview({ file, preview });
      } else
        setError(
          parsed.error.issues.some((issue) => issue.path.join(".") === "snapshot.version")
            ? t`Phiên bản file bot chưa được hỗ trợ.`
            : t`File bot không hợp lệ.`,
        );
    } catch (cause) {
      if (current === read.current)
        setError(
          cause instanceof SyntaxError
            ? t`File bot không hợp lệ.`
            : errorText(cause, t`Chưa xem được file bot.`),
        );
    }
  }
  return (
    <div className="space-y-3">
      <input
        key={inputKey}
        type="file"
        accept=".vnbot.bot,.json,application/json"
        aria-label={t`Nhập file bot`}
        onChange={(event) => void select(event.target.files?.[0])}
        disabled={!!review}
      />
      {error && <p role="alert">{error}</p>}
      {review && <FileReview {...review} {...actions} onReset={reset} />}
    </div>
  );
}

function FileReview({
  file,
  preview,
  onCreating,
  onCreated,
  onReset,
}: Actions & { file: BotFile; preview: BotSharePreviewItem; onReset: () => void }) {
  const [key] = useState(() => newClientId());
  const queries = useSpaceQueries();
  const create = useSave({
    save: (_: undefined, rpc) => rpc.botShares.importFile({ file, importKey: key }),
    stale: [queries.bots.list.queryOptions().queryKey],
    closesScreen: true,
    onSaved: onCreated,
    onFailed: () => onCreating(false),
  });
  return (
    <section className="space-y-4">
      <BotAvatar
        avatarSet={file.snapshot.avatarSet}
        color={file.snapshot.color}
        identity={file.snapshot.name}
        size={64}
      />
      <SectionHeading>{file.snapshot.name}</SectionHeading>
      <p>{file.snapshot.description}</p>
      <SnapshotContent primary={preview} />
      {create.error && <p role="alert">{errorText(create.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={create.pending}
          onClick={() => {
            onCreating(true);
            create.run(undefined);
          }}
        >
          <Trans>Nhận bot</Trans>
        </Button>
        <Button variant="outline" disabled={create.pending} onClick={onReset}>
          <Trans>Chọn file khác</Trans>
        </Button>
      </div>
    </section>
  );
}
