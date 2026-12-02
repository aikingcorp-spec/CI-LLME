import type { BenefitItem } from "@rakazo/contracts";
import { useRouter } from "expo-router";
import { ActivityIndicator, Alert, ScrollView } from "react-native";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { openExternalUrl } from "../../lib/platform/open-url";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { openFromSettingsSheet } from "../../lib/settings/settings-sheet";

export default function BenefitsScreen() {
  const read = useScreenQuery(rpcQuery("billing/benefits"));
  const router = useRouter();
  const pricing = () =>
    openFromSettingsSheet(router, {
      pathname: "/paywall",
      params: { dismissible: "1", plan: "team" },
    });
  if (!read.data)
    return read.isError ? (
      <SettingsRow title="Không tải được quyền lợi. Thử lại" onPress={() => void read.refetch()} />
    ) : (
      <ActivityIndicator />
    );
  const { items, plan, teamPreview } = read.data;
  function open(item: BenefitItem) {
    if (item.pending) return Alert.alert(item.title, item.pending);
    if (item.link === "?templates") return router.push("/bot-templates");
    if (item.link === "?settings=computer") return router.push("/computers");
    void openExternalUrl(item.link);
  }
  const group = (label: string, rows: BenefitItem[]) => (
    <SettingsGroup key={label} label={label}>
      {rows.map((item) => (
        <SettingsRow
          key={item.id}
          title={item.title}
          detail={[item.demo && "Mẫu", item.description, item.conditions, item.disclosure]
            .filter(Boolean)
            .join("\n")}
          value={item.action}
          onPress={() => open(item)}
        />
      ))}
    </SettingsGroup>
  );
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic">
      {read.data.pioneer && (
        <SettingsGroup label="Thành viên tiên phong (mẫu)">
          {read.data.pioneer.gifts.map((g) => (
            <SettingsRow key={g} title="Quà mẫu" value={g} />
          ))}
          {read.data.pioneer.protectedUntil && (
            <SettingsRow
              title="Giữ giá đến"
              value={new Date(read.data.pioneer.protectedUntil).toLocaleDateString("vi-VN")}
            />
          )}
        </SettingsGroup>
      )}
      {group(
        "Đang dùng được",
        items.filter((i) => i.group === "privilege" || i.group === "gift"),
      )}
      {group(
        "Hệ sinh thái AIKING",
        items.filter((i) => i.group === "ecosystem"),
      )}
      {group(
        "Ưu đãi đối tác",
        items.filter((i) => i.group === "partner"),
      )}
      <SettingsGroup label="Mở khi lên gói Team">
        {teamPreview.map((item) => (
          <SettingsRow
            key={item.id}
            title={item.title}
            detail={item.description}
            value="Xem gói Team"
            onPress={pricing}
          />
        ))}
      </SettingsGroup>
      {plan === "free" && (
        <SettingsGroup>
          <SettingsRow
            title="Khám phá gói Starter và gói Team"
            onPress={() => void openExternalUrl("https://vnbot.run/pricing/")}
          />
        </SettingsGroup>
      )}
    </ScrollView>
  );
}
