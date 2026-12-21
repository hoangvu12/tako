import { useState, type ReactNode } from "react";
import type { Bot } from "@/state/store";
import type { ThreadMail } from "@/lib/peer-message";
import { t } from "@/lib/i18n";
import { BotAvatar } from "./Avatar";
import { EventChip, EventLabel, EventLine } from "./EventLine";
import { ThreadRefText } from "./ThreadRefs";

export function remoteThreadBrief(bots: readonly Bot[], botId: string, threadId: string): { from?: string } | undefined {
  const parent = bots.find((bot) => bot.id === botId)?.tasks?.find((task) => task.threadId === threadId)?.parent;
  if (!parent) return undefined;
  const title = bots.flatMap((bot) => bot.tasks ?? []).find((task) => task.threadId === parent.threadId)?.title;
  return title ? { from: `#${title}` } : {};
}

export function ThreadMailFold({ mail, bots, children }: { mail: ThreadMail; bots: readonly Bot[]; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <ThreadMailLine mail={mail} bots={bots} expanded={expanded} onToggle={() => setExpanded((open) => !open)} />
      {expanded && children}
    </>
  );
}

function ThreadMailLine({ mail, bots, expanded, onToggle }: {
  mail: ThreadMail;
  bots: readonly Bot[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const bot = bots.find((one) => one.id === mail.botId)
    ?? (mail.kind === "brief" ? undefined : bots.find((one) => one.tasks?.some((task) => task.threadId === mail.threadId)));
  const name = mail.kind === "result" ? mail.title : bot?.name ?? mail.name ?? (mail.kind === "message" ? mail.from : "");
  const chip = (
    <EventChip
      wideGap
      leading={bot && <BotAvatar bot={bot} state="happy" size={16} motion="none" motionKey={0} animated={false} />}
      title={name}
      aria-expanded={expanded}
      aria-label={t(expanded ? "chat.event.hideThreadMail" : "chat.event.showThreadMail", { name })}
      onClick={onToggle}
    >
      {name}
    </EventChip>
  );
  if (mail.kind === "result") {
    return (
      <EventLine data-thread-mail={mail.ok ? "finished" : "failed"}>
        {chip}
        <EventLabel tone={mail.ok ? "secondary" : "danger"}>{t(mail.ok ? "chat.event.threadFinished" : "chat.event.threadFailed")}</EventLabel>
      </EventLine>
    );
  }
  return (
    <EventLine data-thread-mail={mail.kind}>
      {chip}
      <EventLabel>{t(mail.kind === "message" ? "chat.event.sentFrom" : mail.from ? "chat.event.startedThisFrom" : "chat.event.startedThis")}</EventLabel>
      {mail.from && <span className="ml-1 min-w-0 truncate"><ThreadRefText text={mail.from} /></span>}
    </EventLine>
  );
}
