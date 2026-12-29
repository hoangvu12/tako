import { BellOff, Copy, Forward, Pencil, Pin, PinOff, RefreshCw, RotateCw, Square, Trash2, Volume2 } from "@/icons";
import { t } from "@/lib/i18n";
import { copyMessage } from "@/lib/message-copy";
import type { ConfigStatus, Message } from "@/state/store";
import { useOtherDevice } from "@/lib/other-device";
import { useChatRows } from "./chat-rows-context";
import { ACTION_ICON, type MessageMenuItem } from "./MessageActions";
import { useSpeakAction } from "./SpeakButton";
import { forwarding } from "@/components/organisms/forward/forward-message";
import { reloadPage } from "@/components/organisms/mini-apps/page-reloads";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";

export type PinAction = { pinned: boolean; onToggle: () => void };

export function usePin(messageId: string, pinned: boolean): PinAction | undefined {
  const { botId, threadId, dispatch } = useChatRows();
  if (useOtherDevice()?.offline) return undefined;
  return { pinned, onToggle: () => dispatch({ type: "updateTask", botId, threadId, patch: { pinnedMessageId: pinned ? "" : messageId } }) };
}

export function copyItem(text: string): MessageMenuItem[] {
  return text.trim() ? [{ key: "copy", icon: <Copy {...ACTION_ICON} />, label: t("chat.copyMessage"), onSelect: () => { void copyMessage(text); } }] : [];
}

export function useForwarding(message: Message): (() => void) | undefined {
  const { botId, botName, threadId, bots } = useChatRows();
  const isOffline = Boolean(useOtherDevice()?.offline);
  return forwarding(message, { botId, botName, threadId, bots, isOffline });
}

export function forwardItem(onForward: (() => void) | undefined): MessageMenuItem[] {
  return onForward ? [{ key: "forward", icon: <Forward {...ACTION_ICON} className="rtl:-scale-x-100" />, label: t("chat.forward"), onSelect: onForward }] : [];
}

export function reloadPageItem({ id, app }: Message): MessageMenuItem[] {
  return app?.source === "html" && app.doc ? [{ key: "reload-page", icon: <RotateCw {...ACTION_ICON} />, label: t("html.reload"), onSelect: () => reloadPage(id) }] : [];
}

function pinItem(pin: PinAction | undefined): MessageMenuItem[] {
  if (!pin) return [];
  return [{
    key: "pin",
    icon: pin.pinned ? <PinOff {...ACTION_ICON} /> : <Pin {...ACTION_ICON} />,
    label: pin.pinned ? t("chat.unpinMessage") : t("chat.pinMessage"),
    title: pin.pinned ? t("chat.unpinHint") : t("chat.pinHintChat"),
    onSelect: pin.onToggle,
  }];
}

function truncateItem(onTruncate: (() => void) | undefined): MessageMenuItem[] {
  if (!onTruncate) return [];
  return [{
    key: "truncate",
    icon: <Trash2 {...ACTION_ICON} />,
    label: t("chat.deleteFromHere"),
    title: t("chat.deleteFromHereHint"),
    idleOnly: true,
    onSelect: onTruncate,
  }];
}

export function useAskedTruncate(truncate: (() => void) | undefined): (() => void) | undefined {
  const askConfirm = useAskOnBotDevice();
  return truncate && (() => void askConfirm({
    title: t("chat.deleteFromHereConfirmTitle"),
    body: t("chat.deleteFromHereConfirmBody"),
    confirmLabel: t("common.delete"),
  }).then((confirmed) => { if (confirmed) truncate(); }));
}

export function useBotMessageMenu({
  text,
  botId,
  messageId,
  voiceId,
  tts,
  localVoice,
  canSpeak,
  onRegenerate,
  onTruncate,
  pin,
  onStopSending,
}: {
  text: string;
  botId?: string;
  messageId: string;
  voiceId?: string;
  tts: ConfigStatus["tts"];
  localVoice: boolean;
  canSpeak: boolean;
  onRegenerate?: () => void;
  onTruncate?: () => void;
  pin?: PinAction;
  onStopSending?: () => void;
}): MessageMenuItem[] {
  const speak = useSpeakAction({ text, botId, messageId, voiceId, tts, localVoice });
  const items: MessageMenuItem[] = [];
  if (canSpeak && text) {
    items.push({
      key: "speak",
      icon: speak.mine ? <Square {...ACTION_ICON} /> : <Volume2 {...ACTION_ICON} />,
      label: speak.mine ? t("chat.speak.stop") : t("chat.speak.read"),
      title: speak.label,
      disabled: !speak.ready,
      note: speak.ready ? undefined : speak.label,
      onSelect: speak.toggle,
    });
  }
  if (onRegenerate) items.push({ key: "regenerate", icon: <RefreshCw {...ACTION_ICON} />, label: t("chat.regenerate"), onSelect: onRegenerate });
  items.push(...truncateItem(onTruncate));
  items.push(...pinItem(pin));
  if (onStopSending) items.push({ key: "stop-sending", icon: <BellOff {...ACTION_ICON} />, label: t("chat.stopSending"), onSelect: onStopSending });
  return items;
}

export function userMessageMenu({ onEdit, onTruncate, pin }: { onEdit?: () => void; onTruncate?: () => void; pin?: PinAction }): MessageMenuItem[] {
  return [
    ...(onEdit ? [{ key: "edit", icon: <Pencil {...ACTION_ICON} />, label: t("chat.editMessage"), onSelect: onEdit, idleOnly: true }] : []),
    ...truncateItem(onTruncate),
    ...pinItem(pin),
  ];
}
