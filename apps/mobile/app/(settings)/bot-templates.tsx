import { useLingui } from "@lingui/react/macro";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BotTemplateIcon } from "../../components/bots/bot-template-icon";
import { NativeActionButton } from "../../components/native/native-action-button";
import { NativeSegmentedControl } from "../../components/native/native-segmented-control";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { errorText } from "../../lib/api/user-error";
import { botTemplateCopy } from "../../lib/bots/bot-template-copy";
import { useSideInsets } from "../../lib/layout/side-insets";
import { native, useThemedStyles } from "../../lib/native/native";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";

/** Ready-made bots; each one's page shows an example of what it sends. */
export default function BotTemplatesScreen() {
  const [tab, setTab] = useState<"discover" | "mine" | "updates">("discover");
  const router = useRouter();
  const sideInsets = useSideInsets();
  const styles = useThemedStyles(createStyles);
  const { t } = useLingui();
  const templates = useScreenQuery(rpcQuery("bots/templates"));
  const { refetch } = templates;
  const open = (id: string) => router.push({ pathname: "/bot-template", params: { id } });

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        style={sideInsets}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        {templates.error && !templates.data ? (
          <View style={styles.list}>
            <Text style={styles.error}>
              {errorText(templates.error, t`Could not load templates`)}
            </Text>
            <NativeActionButton
              fill={false}
              label={t`Retry`}
              onPress={() => void refetch()}
              prominence="secondary"
            />
          </View>
        ) : null}
        {templates.isPending ? (
          <ActivityIndicator color={native.secondaryLabel} accessibilityLabel={t`Loading…`} />
        ) : null}
        {templates.data?.length ? (
          <>
            <NativeSegmentedControl
              accessibilityLabel={t`Kho bot`}
              value={tab}
              onChange={setTab}
              options={[
                { value: "discover", label: t`Khám phá` },
                { value: "mine", label: t`Của tôi` },
                {
                  value: "updates",
                  label:
                    t`Có bản mới` + " (" + templates.data.filter((t) => t.previous).length + ")",
                },
              ]}
            />
            <SettingsGroup>
              {templates.data
                .filter((t) => (tab === "mine" ? t.botId : tab === "updates" ? t.previous : true))
                .map((template) => {
                  const { name, summary } = botTemplateCopy(template);
                  return (
                    <SettingsRow
                      key={template.id}
                      testID="bot-template-row"
                      accessibilityRole="button"
                      title={name}
                      detail={
                        tab === "mine" && template.installedVersion
                          ? t`Bản` + " " + template.installedVersion
                          : summary
                      }
                      leading={<BotTemplateIcon id={template.id} />}
                      chevron="right"
                      onPress={() => open(template.id)}
                    />
                  );
                })}
            </SettingsGroup>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles() {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: native.page },
    content: { padding: 16, gap: 14 },
    list: { gap: 8 },
    error: { color: native.secondaryLabel, fontSize: 14 },
  });
}
