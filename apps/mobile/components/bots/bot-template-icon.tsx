import { catalogBotAvatar } from "@rakazo/core";
import type Ionicons from "@react-native-vector-icons/ionicons";
import type { ComponentProps } from "react";
import { View } from "react-native";
import { native } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";
import { BotAvatar } from "./bot-avatar";

type TemplateSymbol = { ios: string; android: ComponentProps<typeof Ionicons>["name"] };

/** The mark for bot templates as a whole. */
export const BOT_TEMPLATES_SYMBOL: TemplateSymbol = {
  ios: "square.grid.2x2",
  android: "grid-outline",
};

/** Use the installed bot’s portrait wherever a template has an identity. */
export function BotTemplateIcon({ id, size = 32 }: { id?: string; size?: number }) {
  if (id) return <BotAvatar {...catalogBotAvatar(id)} identity={id} size={size} />;
  const symbol = BOT_TEMPLATES_SYMBOL;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        borderCurve: "continuous",
        backgroundColor: native.fillPressed,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <NativeSymbol {...symbol} size={Math.round(size * 0.5)} color={native.label} />
    </View>
  );
}
