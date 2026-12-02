import { Trans, useLingui } from "@lingui/react/macro";
import type {
  CapabilityInstall,
  PluginMarketplaceEntry,
  PluginUpdateCheck,
} from "@rakazo/contracts";
import { PLUGIN_LOCAL_NOTICE, PLUGIN_LOCAL_SCOPE, PLUGIN_LOCAL_STATUS } from "@rakazo/contracts";
import { matchesPluginQuery } from "@rakazo/core";
import { Button, Input, SectionHeading, Spinner } from "@rakazo/ui-web";
import { useMutation } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { useState } from "react";
import type { PluginSelection } from "../../components/integrations/plugin-marketplace";
import {
  PluginDetail,
  PluginRow,
  pluginSelection,
} from "../../components/integrations/plugin-marketplace";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { ViewTitle } from "./parts";

export function PluginLibrary({
  entries,
  installs,
  loading,
  unavailable,
  onBack,
  onOpen,
}: {
  entries: PluginMarketplaceEntry[];
  installs: CapabilityInstall[];
  loading: boolean;
  unavailable: boolean;
  onBack: () => void;
  onOpen: (selection: PluginSelection) => void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(18);
  const installedSources = new Set(installs.map((install) => install.source));
  const matches = entries.filter((entry) => matchesPluginQuery(entry, query));
  const groups = [
    {
      label: t`AIKING`,
      entries: matches.filter((entry) => entry.official === true && !entry.runtimeNotice),
    },
    {
      label: t`Cộng đồng`,
      entries: matches.filter((entry) => !entry.official && !entry.runtimeNotice),
    },
    { label: t`Thử nghiệm`, entries: matches.filter((entry) => entry.runtimeNotice) },
  ];

  return (
    <div className="space-y-4 py-4">
      <ViewTitle title={t`Plugins`} onBack={onBack} />
      {installs.length ? (
        <section>
          <SectionHeading as="h3">
            <Trans>Đã cài</Trans>
          </SectionHeading>
          {installs.map((install) => {
            const entry = entries.find((row) => row.installedSource === install.source);
            const selection = entry
              ? pluginSelection(entry)
              : {
                  name: install.name,
                  source: install.source,
                  installedSource: install.source,
                };
            return (
              <Button key={install.id} variant="ghost" onClick={() => onOpen(selection)}>
                {selection.name}
              </Button>
            );
          })}
        </section>
      ) : null}
      <Input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setLimit(18);
        }}
        aria-label={t`Tìm plugin`}
        placeholder={t`Tìm plugin`}
      />
      {loading ? <Spinner aria-label={t`Đang tải plugin`} /> : null}
      {unavailable ? (
        <p role="status">
          <Trans>Một số nguồn plugin chưa tải được.</Trans>
        </p>
      ) : null}
      {groups.map((group) =>
        group.entries.length ? (
          <section key={group.label} className="space-y-2">
            <SectionHeading as="h3">{group.label}</SectionHeading>
            {group.entries.slice(0, limit).map((entry) => (
              <div key={entry.id}>
                <PluginRow
                  name={entry.displayName}
                  description={entry.description}
                  logo={entry.logo}
                  installed={installedSources.has(entry.installedSource)}
                  onOpen={() => onOpen(pluginSelection(entry))}
                />
                {entry.runtimeNotice ? (
                  <div className="px-2.5">
                    <RuntimeNotice notice={entry.runtimeNotice} />
                  </div>
                ) : null}
              </div>
            ))}
          </section>
        ) : null,
      )}
      {groups.some((group) => group.entries.length > limit) ? (
        <Button variant="ghost" onClick={() => setLimit((count) => count + 18)}>
          <Trans>Xem thêm</Trans>
        </Button>
      ) : null}
      {!loading && matches.length === 0 && !unavailable ? (
        <p>
          <Trans>Không tìm thấy plugin.</Trans>
        </p>
      ) : null}
    </div>
  );
}

export function SettingsPluginDetail({
  entry,
  ...detail
}: ComponentProps<typeof PluginDetail> & { entry?: PluginMarketplaceEntry }) {
  const { t } = useLingui();
  const install = detail.installs.find((row) => row.source === detail.selection.installedSource);
  const notice = entry?.runtimeNotice ?? install?.config.runtimeNotice;
  if (entry?.supportedHere === false && !install) {
    return (
      <div className="space-y-3 py-4">
        <ViewTitle title={entry.displayName} onBack={detail.onBack} />
        <RuntimeNotice
          notice={
            typeof notice === "string" ? notice : t`Plugin này không chạy trên bản VNBot hiện tại.`
          }
        />
      </div>
    );
  }
  return (
    <>
      <PluginDetail {...detail} />
      {typeof notice === "string" ? <RuntimeNotice notice={notice} /> : null}
      {install ? (
        <PluginUpdate key={install.id} install={install} onChanged={detail.onChanged} />
      ) : null}
    </>
  );
}

function RuntimeNotice({ notice }: { notice: string }) {
  return notice === PLUGIN_LOCAL_NOTICE ? (
    <div className="text-body-sm text-muted-foreground">
      <p>{PLUGIN_LOCAL_STATUS}</p>
      <p>{PLUGIN_LOCAL_SCOPE}</p>
    </div>
  ) : (
    <p className="text-body-sm text-muted-foreground">{notice}</p>
  );
}

function PluginUpdate({
  install,
  onChanged,
}: {
  install: CapabilityInstall;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const check = useMutation(queries.capabilities.checkPluginUpdates.mutationOptions());
  const save = useSave({
    save: (candidate: Extract<PluginUpdateCheck, { status: "available" }>, client) =>
      client.capabilities.updatePlugin({
        id: install.id,
        source: candidate.preview.pinnedSource,
        digest: candidate.preview.digest,
        currentVersion: candidate.currentVersion,
        currentDigest: candidate.currentDigest,
      }),
    stale: [
      queries.mcp.servers.list.key(),
      queries.capabilities.list.key(),
      queries.agentSkills.list.key(),
    ],
    onSaved: async () => {
      await onChanged();
      check.reset();
    },
  });
  const candidate =
    check.data?.status === "available" &&
    check.data.currentVersion === install.version &&
    check.data.currentDigest === install.digest
      ? check.data
      : undefined;
  const error = check.error ?? save.error;

  return (
    <div className="space-y-2 border-t border-border py-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={check.isPending || save.pending}
          onClick={() => {
            save.reset();
            check.mutate({ id: install.id });
          }}
        >
          <Trans>Kiểm tra cập nhật</Trans>
        </Button>
        {candidate ? (
          <Button disabled={save.pending || check.isPending} onClick={() => save.run(candidate)}>
            <Trans>Cập nhật</Trans>
          </Button>
        ) : null}
      </div>
      {check.data?.status === "current" ? (
        <p role="status">
          <Trans>Đang dùng bản mới nhất.</Trans>
        </p>
      ) : null}
      {candidate ? (
        <div role="status" className="space-y-1 text-body-sm text-muted-foreground">
          <p>
            <Trans>Bản mới</Trans>{" "}
            {candidate.preview.version ?? candidate.preview.resolvedSha.slice(0, 12)}
          </p>
          {candidate.preview.runtimeNotice ? (
            <RuntimeNotice notice={candidate.preview.runtimeNotice} />
          ) : null}
          {candidate.preview.mcpServers.map((server) => (
            <p key={server.name} className="break-all">
              {server.endpoint}
            </p>
          ))}
        </div>
      ) : null}
      {error ? <p role="alert">{errorText(error, t`Không thể cập nhật plugin.`)}</p> : null}
    </div>
  );
}
