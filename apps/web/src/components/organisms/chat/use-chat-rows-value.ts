import { useCallback, useEffect, useMemo, useState } from "react";
import { sendCancelTool } from "@/lib/cancel-tool";
import { advancedFeature } from "@/lib/feature-flags";
import { activeLocale } from "@/lib/i18n";
import { localSystemVoiceActive } from "@/lib/local-voice";
import { modelName } from "@/lib/model-label";
import { friendlyError } from "@/lib/plain-error";
import { api, useStore, type Bot, type ConfigStatus, type InstanceInfo, type Message } from "@/state/store";
import type { ChatRows, ChatShows } from "./chat-rows-context";
import { isConversational, useThreadOpenedAt } from "./ConversationalReply";
import { useDrawnBots } from "./use-drawn-bots";

function useChatShows(config: ConfigStatus | null | undefined, instances: readonly InstanceInfo[]): ChatShows {
  const trace = advancedFeature(config, "advancedTrace");
  const model = advancedFeature(config, "advancedModelName"), usage = advancedFeature(config, "advancedTurnUsage"), timing = advancedFeature(config, "advancedTurnTiming");
  return useMemo(() => ({ trace, model, usage, timing, modelLabel: (id: string) => modelName(id, instances) }),
    [trace, model, usage, timing, instances]);
}

export function useChatRowsValue({ bot, showToolCalls, canWrite, bubbleStyle, onReply }: {
  bot: Bot;
  showToolCalls: boolean;
  canWrite: boolean;
  bubbleStyle: ChatRows["bubbleStyle"];
  onReply: (message: Message) => void;
}) {
  const { state, dispatch } = useStore();
  const focus = state.focusMessage?.threadId === bot.threadId ? state.focusMessage : null;
  const shows = useChatShows(state.config, state.instances);
  const bots = useDrawnBots();
  const mentionPeers = useMemo(() => bots.filter((peer) => peer.id !== bot.id), [bots, bot.id]);
  const tts = state.config?.tts;
  const localVoice = localSystemVoiceActive(tts, bot.voice);
  const locale = activeLocale();
  const openedAt = useThreadOpenedAt(bot.threadId);
  const cancels = state.instances.find((i) => i.instanceId === bot.modelSelection.instanceId)?.capabilities?.cancelActiveTool === true;
  const stopStep = advancedFeature(state.config, "advancedStopStep");
  const cancelTool = useMemo(() => cancels && canWrite && stopStep
    ? (itemId: string) => sendCancelTool(api, { botId: bot.id, threadId: bot.threadId, itemId }, (error) => dispatch({ type: "error", message: friendlyError(error), threadId: bot.threadId }))
    : undefined, [cancels, canWrite, stopStep, bot.id, bot.threadId, dispatch]);
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => setEditingId(null), [bot.id, bot.threadId]);
  const cancelEdit = useCallback(() => setEditingId(null), []);
  const submitEdit = useCallback(
    (messageId: string, text: string) => {
      setEditingId(null);
      dispatch({ type: "editMessage", botId: bot.id, threadId: bot.threadId, messageId, text });
    },
    [bot.id, bot.threadId, dispatch],
  );
  const profileName = state.config?.profile?.name;
  const rows = useMemo<ChatRows>(
    () => ({ botId: bot.id, threadId: bot.threadId, botName: bot.name, botColor: bot.color, voiceId: bot.voice, tts, localVoice, bots, mentionPeers, mentionPerson: { profileName }, focus, showToolCalls, locale, dispatch, bubbleStyle, conversational: isConversational(bot.replyStyle), canReact: canWrite, openedAt, cancelTool, shows, onStartEdit: setEditingId, onCancelEdit: cancelEdit, onSubmitEdit: submitEdit, onReply }),
    [bot.id, bot.threadId, bot.name, bot.color, bot.voice, tts, localVoice, bots, mentionPeers, profileName, focus, showToolCalls, locale, dispatch, bubbleStyle, bot.replyStyle, canWrite, openedAt, cancelTool, shows, cancelEdit, submitEdit, onReply],
  );
  return { rows, editingId, focus };
}
