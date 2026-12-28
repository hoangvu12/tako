import { Fragment, useContext, type CSSProperties, type ReactNode } from "react";
import { mentionClassName, mentionRanges, type MentionBot, type MentionPeer } from "@/lib/mentions";
import { linkRanges } from "@/lib/link-ranges";
import { WebLink } from "./ChatLinks";
import { openBot } from "@/state/thread-navigation";
import { StoreRefContext } from "@/state/store-ref-context";
import { BotAvatar } from "@/components/atoms/Avatar";

export function MentionChip({ bot }: { bot: MentionBot }) {
  const store = useContext(StoreRefContext);
  const className = "mention-highlight bot-identity mention-chip";
  const body = <>
    <BotAvatar bot={bot} size={16} animated={false} label="" />
    <span className="mention-chip-at">@</span>{bot.name}
  </>;
  if (!store || !bot.id) return <span className={className} data-bot-color={bot.color}>{body}</span>;
  const open = () => {
    const found = store.state().bots.find((one) => one.id === bot.id);
    if (found) openBot(store.dispatch, found);
  };
  return <button type="button" className={className} data-bot-color={bot.color} onClick={open}>{body}</button>;
}

/** The "@" of a bot mention in the composer's mirror, drawn as the bot's face. The glyph stays in the text, unseen, so the
 * field's caret keeps its place. The face is no wider than the "@" (about 12.7px at a 14px font), so it never paints past
 * the field's edge. */
function MentionAt({ bot }: { bot: MentionBot }) {
  return (
    <span className="mention-at">
      @<span className="mention-at-face" aria-hidden="true"><BotAvatar bot={bot} size={12} animated={false} label="" /></span>
    </span>
  );
}

export function MentionText({ text, peers, links, hoverStart, command, unsettledWords, chips = true }: {
  text: string; peers: readonly MentionPeer[]; links?: "highlight" | "open";
  hoverStart?: number | null;
  command?: { end: number; color: string };
  unsettledWords?: { start: number; end: number } | null;
  chips?: boolean;
}) {
  const addresses = links ? linkRanges(text) : [];
  const mentions = mentionRanges(text, peers)
    .filter((range) => !addresses.some((link) => range.start < link.end && link.start < range.end));
  const ranges = [
    ...(command ? [{ start: 0, end: command.end, command: command.color }] : []),
    ...addresses.map((link) => ({ ...link, link: true as const })), ...mentions,
  ].sort((a, b) => a.start - b.start);
  const plain = (from: number, to: number): ReactNode => {
    const start = Math.max(from, unsettledWords?.start ?? to), stop = Math.min(to, unsettledWords?.end ?? from);
    return start < stop ? <>{text.slice(from, start)}<span data-dictation-loose="" className="text-ink/[0.54]">{text.slice(start, stop)}</span>{text.slice(stop, to)}</> : text.slice(from, to);
  };
  let end = 0;
  const parts = ranges.map((range) => {
    const prefix = plain(end, range.start);
    end = range.end;
    const value = text.slice(range.start, range.end);
    let node: ReactNode;
    if ("command" in range) {
      node = <span className="slash-command" data-text={value} style={{ "--slash-color": range.command } as CSSProperties}>{value}</span>;
    } else if ("link" in range) {
      node = links === "open"
        ? <WebLink href={range.href}>{value}</WebLink>
        : <span className="link-pill" data-link-start={range.start} data-link-end={range.end} data-href={range.href}
          data-hover={hoverStart === range.start ? "" : undefined}>{value}</span>;
    } else {
      node = !range.bot ? <span className={mentionClassName(range)}>{value}</span>
        : chips ? <MentionChip bot={range.bot} />
        : <span className={mentionClassName(range)} data-bot-color={range.bot.color}><MentionAt bot={range.bot} />{value.slice(1)}</span>;
    }
    return <Fragment key={range.start}>{prefix}{node}</Fragment>;
  });
  return <>{parts}{plain(end, text.length)}</>;
}
