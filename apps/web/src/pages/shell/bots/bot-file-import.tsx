import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, BotFile } from "@rakazo/contracts";
import { BOT_FILE_MAX_BYTES, BotFileSchema } from "@rakazo/contracts";
import { newClientId } from "@rakazo/core";
import { BotAvatar, Button, SectionHeading } from "@rakazo/ui-web";
import { useRef, useState } from "react";
import { SnapshotContent } from "../../../components/bot-shares/snapshot-content";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { errorText } from "../../../lib/query/user-error";

type Actions = { onCreated: (bot: Bot) => void; onCreating: (creating: boolean) => void };

export function BotFileImport(actions: Actions) {
  const { t } = useLingui();
  const [file, setFile] = useState<BotFile | null>(null);
  const [error, setError] = useState("");
  const read = useRef(0);
  async function select(input: File | undefined) {
    const current = ++read.current;
    setFile(null);
    setError("");
    if (!input) return;
    if (input.size > BOT_FILE_MAX_BYTES) {
      setError(t`File bot quá lớn.`);
      return;
    }
    try {
      const parsed = BotFileSchema.safeParse(JSON.parse(await input.text()));
      if (current !== read.current) return;
      if (parsed.success) setFile(parsed.data);
      else
        setError(
          parsed.error.issues.some((issue) => issue.path.join(".") === "snapshot.version")
            ? t`Phiên bản file bot chưa được hỗ trợ.`
            : t`File bot không hợp lệ.`,
        );
    } catch {
      if (current === read.current) setError(t`File bot không hợp lệ.`);
    }
  }
  return (
    <div className="space-y-3">
      <input
        type="file"
        accept="application/json,.json"
        aria-label={t`Nhập file bot`}
        onChange={(event) => void select(event.target.files?.[0])}
        disabled={!!file}
      />
      {error && <p role="alert">{error}</p>}
      {file && <FileReview file={file} {...actions} />}
    </div>
  );
}

function FileReview({ file, onCreating, onCreated }: Actions & { file: BotFile }) {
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
      <SnapshotContent primary={file.snapshot} />
      {create.error && <p role="alert">{errorText(create.error)}</p>}
      <Button
        disabled={create.pending}
        onClick={() => {
          onCreating(true);
          create.run(undefined);
        }}
      >
        <Trans>Nhận bot</Trans>
      </Button>
    </section>
  );
}
