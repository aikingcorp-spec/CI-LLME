import { useLingui } from "@lingui/react/macro";
import type { BenefitItem } from "@rakazo/contracts";
import { useRouter } from "expo-router";
import { ActivityIndicator, Alert, ScrollView } from "react-native";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { openExternalUrl } from "../../lib/platform/open-url";
import { accountRpcQuery, rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { openFromSettingsSheet } from "../../lib/settings/settings-sheet";

export default function BenefitsScreen() {
  const { t, i18n } = useLingui();
  const billing = useScreenQuery(accountRpcQuery("me"));
  const read = useScreenQuery(rpcQuery("billing/benefits"));
  const router = useRouter();
  const pricing = () =>
    openFromSettingsSheet(router, {
      pathname: "/paywall",
      params: { dismissible: "1", plan: "team" },
    });
  if (!read.data)
    return read.isError ? (
      <SettingsRow
        title={t`Could not load benefits. Try again`}
        onPress={() => void read.refetch()}
      />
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
  const group = (label: string, rows: BenefitItem[]) =>
    rows.length > 0 && (
      <SettingsGroup key={label} label={label}>
        {rows.map((item) => (
          <SettingsRow
            key={item.id}
            title={item.title}
            detail={[item.demo && t`Sample`, item.description, item.conditions, item.disclosure]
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
      {read.data.pioneer &&
        (read.data.pioneer.gifts.length > 0 || read.data.pioneer.protectedUntil) && (
          <SettingsGroup label={t`Early members (sample)`}>
            {read.data.pioneer.gifts.map((g) => (
              <SettingsRow key={g} title={t`Sample gift`} value={g} />
            ))}
            {read.data.pioneer.protectedUntil && (
              <SettingsRow
                title={t`Price protected until`}
                value={new Date(read.data.pioneer.protectedUntil).toLocaleDateString(i18n.locale)}
              />
            )}
          </SettingsGroup>
        )}
      {group(
        t`Available now`,
        items.filter((i) => i.group === "privilege" || i.group === "gift"),
      )}
      {group(
        t`AIKING ecosystem`,
        items.filter((i) => i.group === "ecosystem"),
      )}
      {group(
        t`Partner offers`,
        items.filter((i) => i.group === "partner"),
      )}
      {teamPreview.length > 0 && (
        <SettingsGroup label={t`Available with Team`}>
          {teamPreview.map((item) => (
            <SettingsRow
              key={item.id}
              title={item.title}
              detail={item.description}
              value={billing.data?.billingEnabled ? t`View Team plan` : undefined}
              onPress={billing.data?.billingEnabled ? pricing : undefined}
            />
          ))}
        </SettingsGroup>
      )}
      {plan === "free" && (
        <SettingsGroup>
          <SettingsRow
            title={
              billing.data?.billingEnabled === false
                ? t`Coming soon`
                : t`Explore Starter and Team plans`
            }
            onPress={billing.data?.billingEnabled ? pricing : undefined}
          />
        </SettingsGroup>
      )}
    </ScrollView>
  );
}
