import { useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@rakazo/contracts";
import { Text, View } from "react-native";
import { native } from "../../lib/native/native";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { useThreadReadOnly } from "../../lib/thread/thread-read-only";
import { NativeActionButton } from "../native/native-action-button";

export function SkillSavedCard({
  block,
}: {
  block: Extract<MessageBlock, { kind: "skill_saved" }>;
}) {
  const { t } = useLingui();
  const readOnly = useThreadReadOnly();
  const target = { botId: block.botId, skillId: block.skillId };
  const read = rpcQuery("agentSkills/destination", target);
  const current = useScreenQuery(read);
  const save = useSave({
    save: (destination: "bot" | "personal", send) =>
      send("agentSkills/setDestination", { ...target, destination }),
    stale: [read.queryKey],
  });
  const forBot = (current.data ?? block.destination) === "bot";
  return (
    <View>
      <Text style={{ color: native.label }}>
        {forBot
          ? t`${block.botName} đã học kỹ năng “${block.name}”.`
          : t`Đã lưu “${block.name}” vào kỹ năng cá nhân.`}
      </Text>
      {current.data && !readOnly && (
        <NativeActionButton
          label={forBot ? t`Chỉ giữ cho tôi` : t`Dạy cho ${block.botName}`}
          busy={save.pending}
          onPress={() => save.run(forBot ? "personal" : "bot")}
        />
      )}
    </View>
  );
}
