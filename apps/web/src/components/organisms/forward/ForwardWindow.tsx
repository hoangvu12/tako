import { use, useEffect, useRef, useState } from "react";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { RadioGroup, RadioMark, RadioRow } from "@/components/atoms/Radio";
import { TextArea, type TextAreaProps } from "@/components/atoms/TextArea";
import { Dialog } from "@/components/molecules/Dialog";
import { Problem } from "@/components/molecules/Problem";
import { say } from "@/components/molecules/Toasts";
import { InDrawer, WindowPresence } from "@/components/molecules/Window";
import { Forward } from "@/icons";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { randomUuid } from "@/lib/random-uuid";
import { forwarderOf } from "@/state/server-data/forward";
import type { Bot } from "@/state/store";
import { writesTo } from "@/state/thread-navigation";
import { closeForward, useToForward, type ToForward } from "./open";
import { useBotsToForwardTo } from "./use-bots-to-forward-to";

export function ForwardHost() {
  const sent = useToForward();
  return <WindowPresence>{sent && <ForwardWindow key={`${sent.threadId}:${sent.messageId}`} sent={sent} />}</WindowPresence>;
}

const RowAvatar = ({ bot }: { bot: Bot }) => <BotAvatar bot={bot} size={use(InDrawer) ? 40 : 32} animated={false} />;

const NoteField = (field: Pick<TextAreaProps, "value" | "onValueChange" | "onSubmit" | "disabled">) => (
  <TextArea {...field} grows rows={1} maxRows={4} submitsWith={use(InDrawer) ? undefined : "enter"} dir="auto" placeholder={t("forward.note")} aria-label={t("forward.note")} className="min-w-0 flex-1" />
);

function ForwardWindow({ sent }: { sent: ToForward }) {
  const bots = useBotsToForwardTo(sent.botId);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sendIds] = useState(() => new Map<string, string>());
  const [forwardTo] = useState(() => forwarderOf(sent));
  const isOpen = useRef(true);
  useEffect(() => { isOpen.current = true; return () => { isOpen.current = false; }; }, []);
  const to = bots.find((bot) => bot.id === picked);

  const send = async () => {
    if (!to || sending) return;
    const words = note.trim();
    const attempt = JSON.stringify([to.id, words]);
    const sendId = sendIds.get(attempt) ?? randomUuid();
    sendIds.set(attempt, sendId);
    setSending(true);
    setFailed(null);
    try {
      await forwardTo({ botId: to.id, threadId: writesTo(to) }, words, sendId);
      closeForward(sent);
      say(t("forward.sentTo", { name: to.name }));
    } catch (error) {
      const why = friendlyError(error, t("forward.failed"));
      if (!isOpen.current) return say(why, { tone: "error" });
      setFailed(why);
      setSending(false);
    }
  };

  return (
    <Dialog title={t("forward.title")} onClose={() => closeForward(sent)} fills data-panel-modal="forward">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 pt-1 [scrollbar-width:thin] drawer:px-2 drawer:pt-0.5">
        <RadioGroup label={t("forward.title")} value={to?.id ?? null} onValueChange={setPicked} disabled={sending} className="flex flex-col gap-0.5">
          {bots.map((bot) => (
            <RadioRow key={bot.id} value={bot.id} className="flex h-11 w-full shrink-0 items-center gap-3 rounded-window px-2.5 drawer:h-14 drawer:px-3 ready:hover:bg-ink/[0.04] data-checked:bg-ink/[0.055]">
              <RowAvatar bot={bot} />
              <span dir="auto" className="min-w-0 flex-1 truncate text-start text-body text-ink drawer:text-title">{bot.name}</span>
              <RadioMark chosen={bot.id === to?.id} />
            </RadioRow>
          ))}
        </RadioGroup>
      </div>
      <div className="shrink-0 border-t border-ink/[0.06] px-6 pb-5 pt-3.5 drawer:px-4 drawer:pb-(--window-end)">
        <div className="flex min-w-0 items-center gap-2 px-[3px] pb-2 text-label leading-5 text-ink-secondary">
          <Forward size={15} className="shrink-0 rtl:-scale-x-100" />
          <span dir="auto" className="max-w-[45%] shrink-0 truncate font-medium text-ink">{sent.saidBy}</span>
          <span dir="auto" className="min-w-0 flex-1 truncate">{sent.words}</span>
        </div>
        <Problem at="words" className="pb-2">{failed}</Problem>
        <div className="flex items-end gap-2">
          <NoteField value={note} onValueChange={setNote} onSubmit={() => void send()} disabled={sending} />
          <Button look="primary" disabled={!to} busy={sending} onClick={() => void send()}>{t("chat.send")}</Button>
        </div>
      </div>
    </Dialog>
  );
}
