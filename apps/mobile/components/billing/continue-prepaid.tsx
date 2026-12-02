import type { BillingStatus } from "@rakazo/contracts";
import { PREPAID_BOT_EXPORT_DETAIL } from "@rakazo/contracts";
import { useState } from "react";
import { ActivityIndicator, Alert } from "react-native";
import { openExternalUrl } from "../../lib/platform/open-url";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
export function ContinuePrepaid({
  status,
  onPlans,
  space,
}: {
  status: BillingStatus;
  onPlans: () => void;
  space?: string;
}) {
  const [exporting, setExporting] = useState(false);
  const bots = useScreenQuery(rpcQuery("bots/list", undefined, space), { enabled: exporting });
  const save = useSave({
    target: space ? { scope: "space", spaceId: space } : undefined,
    save: async (botId: string, send) => {
      const { File, Paths } = await import("expo-file-system");
      const sharing = await import("expo-sharing");
      if (!(await sharing.isAvailableAsync())) throw Error("Sharing unavailable");
      const snapshot = await send("botShares/exportFile", { botId });
      const file = new File(Paths.cache, "vnbot-" + encodeURIComponent(botId) + ".bot.json");
      file.create({ overwrite: true });
      try {
        file.writeSync(JSON.stringify(snapshot));
        await sharing.shareAsync(file.uri, { mimeType: "application/json" });
      } finally {
        if (file.exists) file.delete();
      }
    },
    onFailed: () => Alert.alert("Không xuất được file bot."),
  });
  return (
    <SettingsGroup label="Cách tiếp tục">
      {status.retentionEndsAt && status.state === "canceled" && (
        <SettingsRow
          title="Hạn giữ dữ liệu"
          value={new Date(status.retentionEndsAt).toLocaleDateString("vi-VN")}
        />
      )}
      <SettingsRow title="Tiếp tục với VNBot Cloud" onPress={onPlans} />
      <SettingsRow title="Đưa bot về máy của bạn" onPress={() => setExporting(!exporting)} />
      {exporting && (
        <>
          <SettingsRow title="File bot" detail={PREPAID_BOT_EXPORT_DETAIL} />
          {bots.isLoading && <ActivityIndicator />}
          {bots.isError && (
            <SettingsRow title="Thử tải lại danh sách bot" onPress={() => void bots.refetch()} />
          )}
          {bots.data?.length === 0 && <SettingsRow title="Space này chưa có bot." />}
          {bots.data?.map((bot) => (
            <SettingsRow
              key={bot.id}
              disabled={save.pending}
              title="Xuất file bot"
              detail={bot.name}
              onPress={() => save.run(bot.id)}
            />
          ))}
        </>
      )}
      <SettingsRow title="Tự vận hành" value="Chờ hướng dẫn" />
      <SettingsRow
        title="Vào cộng đồng AIKING"
        onPress={() => void openExternalUrl("https://zalo.me/g/qd14ki3pghxb5u3enjxh")}
      />
    </SettingsGroup>
  );
}
