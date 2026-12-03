import type { Bot, VoiceStatus } from "@rakazo/contracts";
import { setCallMinimized, startCall, useCallSession } from "../../lib/calls/call-session";

/** The call in progress, and calling a bot from the chat. */
export function useBotCall({
  phoneCallsEnabled,
  voiceStatus,
  realtimeVoice,
  openVoiceSettings,
}: {
  phoneCallsEnabled: boolean;
  voiceStatus: VoiceStatus | null;
  realtimeVoice?: { enabled: boolean; credentialId: string | null } | null;
  openVoiceSettings: () => void;
}) {
  const call = useCallSession();
  const outgoingCallsEnabled = Boolean(phoneCallsEnabled || realtimeVoice?.enabled);
  /** Calls a bot, or opens voice settings first when no voice is connected. */
  function callBot(bot: Bot) {
    if (!outgoingCallsEnabled) return;
    if (!voiceStatus?.ready && !realtimeVoice?.enabled) {
      openVoiceSettings();
      return;
    }
    startCall({
      botId: bot.id,
      botName: bot.name,
      botColor: bot.color,
      botAvatarSet: bot.avatarSet,
      transcribe: voiceStatus ? Boolean(voiceStatus.transcribe) : undefined,
      realtime:
        realtimeVoice?.enabled && realtimeVoice.credentialId
          ? { credentialId: realtimeVoice.credentialId }
          : undefined,
    });
  }
  /** Returns to the call with this bot when there is one, or starts it. */
  function openCall(bot: Bot) {
    if (call?.botId === bot.id) {
      setCallMinimized(false);
      return;
    }
    callBot(bot);
  }
  return { call, callBot, openCall, outgoingCallsEnabled };
}
