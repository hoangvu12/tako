import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { REACTIONS, reactorBotId, type Reaction } from "../../../../../../packages/shared/reactions";
import { messageActionClass } from "./MessageActions";
import { Icon } from "@/components/atoms/icons/Icon";
import { Popover } from "@/components/molecules/Popover";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, type Bot, type Message } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { friendlyError } from "@/lib/plain-error";

const ME = "user";

const LABEL: Record<Reaction, LocaleKey> = {
  "👍": "chat.reaction.yes",
  "👎": "chat.reaction.no",
  "❤️": "chat.reaction.love",
  "😂": "chat.reaction.laugh",
  "🎉": "chat.reaction.celebrate",
  "👀": "chat.reaction.looking",
};

const labelOf = (emoji: string) => (Object.hasOwn(LABEL, emoji) ? t(LABEL[emoji as Reaction]) : emoji);

type Entry = NonNullable<Message["reactions"]>[number];
const sameEntry = (a: Entry | null | undefined, b: Entry | null | undefined) => a?.emoji === b?.emoji && a?.at === b?.at;

function withOwn(message: Message, entry: Entry | null | undefined): Message {
  const reactions = [...(message.reactions ?? []).filter((reaction) => reaction.by !== ME), ...(entry ? [entry] : [])];
  return { ...message, reactions: reactions.length ? reactions : undefined };
}

const newestTap = new Map<string, number>();
let taps = 0;

function useReaction(threadId: string, message: Message) {
  const { dispatch } = useStoreRef();
  const latest = useRef(message);
  useLayoutEffect(() => { latest.current = message; });
  const own = message.reactions?.find((reaction) => reaction.by === ME);
  const mine = own?.emoji ?? null;
  const react = (emoji: Reaction) => {
    const on = mine !== emoji;
    const shown = on ? { emoji, by: ME, at: Date.now() } : null;
    const key = `${threadId}:${message.id}`;
    const tap = ++taps;
    newestTap.set(key, tap);
    const newest = () => newestTap.get(key) === tap;
    dispatch({ type: "messagePatched", threadId, message: withOwn(message, shown) });
    api<{ message?: Message }>(`/api/threads/${threadId}/messages/${message.id}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji, on }),
    })
      .then((body) => {
        if (body.message && newest()) dispatch({ type: "messagePatched", threadId, message: body.message });
      })
      .catch((error: unknown) => {
        const now = latest.current.reactions?.find((reaction) => reaction.by === ME);
        if (newest() && (sameEntry(now, shown) || sameEntry(now, own))) dispatch({ type: "messagePatched", threadId, message: withOwn(latest.current, own) });
        dispatch({ type: "error", message: friendlyError(error), threadId });
      })
      .finally(() => { if (newest()) newestTap.delete(key); });
  };
  return { mine, react };
}

interface ReactionChoice {
  label: string;
  emoji: Reaction;
  mine: boolean;
  pick: () => void;
}

const choicesOfButtons = new WeakMap<Element, () => readonly ReactionChoice[]>();
export const reactionChoices = (button: Element): readonly ReactionChoice[] => choicesOfButtons.get(button)?.() ?? [];

function walkChoices(event: KeyboardEvent<HTMLDivElement>) {
  const choices = [...event.currentTarget.querySelectorAll("button")];
  const index = choices.indexOf(document.activeElement as HTMLButtonElement);
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const back = rtl ? "ArrowRight" : "ArrowLeft";
  const next = event.key === forward ? index + 1 : event.key === back ? index - 1
    : event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : null;
  if (next === null) return;
  event.preventDefault();
  choices[(next + choices.length) % choices.length]?.focus();
}

export function ReactAction({ threadId, message }: { threadId: string; message: Message }) {
  const { mine, react } = useReaction(threadId, message);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!buttonRef.current) return;
    choicesOfButtons.set(buttonRef.current, () => REACTIONS.map((emoji) => ({ emoji, label: labelOf(emoji), mine: mine === emoji, pick: () => react(emoji) })));
  });

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={t("chat.react")}
        title={open ? undefined : t("chat.react")}
        aria-expanded={open}
        className={cn(messageActionClass, open && "bg-ink/[0.06]")}
      >
        <Icon name="smiley-happy" size={14} />
      </button>
      <Popover
        open={open}
        onClose={close}
        anchor={buttonRef}
        sheet={rowRef}
        role="toolbar"
        label={t("chat.reactions")}
        align="start"
        initialFocus={() => rowRef.current?.querySelector<HTMLElement>("[aria-pressed=true]") ?? rowRef.current?.querySelector<HTMLElement>("button") ?? null}
        onKeyDown={walkChoices}
        className="flex-row items-center gap-1 rounded-full! p-1.5"
      >
        {REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-pressed={mine === emoji}
            aria-label={labelOf(emoji)}
            onClick={() => {
              react(emoji);
              close(true);
            }}
            className={cn(
              "flex size-8 items-center justify-center rounded-full text-[20px] leading-none hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
              mine === emoji && "bg-ink/[0.08]",
            )}
          >
            <span aria-hidden="true">{emoji}</span>
          </button>
        ))}
      </Popover>
    </>
  );
}

type ChipProps = { threadId: string; message: Message; bots?: readonly Bot[]; align?: "start" | "end"; canReact?: boolean; float?: boolean };

export function ReactionChips(props: ChipProps) {
  return props.message.reactions?.length ? <Chips {...props} /> : null;
}

function Chips({ threadId, message, bots = [], align = "start", canReact = true, float = false }: ChipProps) {
  const { mine, react } = useReaction(threadId, message);
  const reactions = message.reactions ?? [];
  const nameOf = (reaction: NonNullable<Message["reactions"]>[number]) => {
    if (reaction.by === ME) return t("chat.you");
    const botId = reactorBotId(reaction.by) ?? reaction.by;
    return bots.find((bot) => bot.id === botId)?.name ?? reaction.name ?? t("approval.someone");
  };
  const justNow = Date.now() - 4_000;
  const shown = [...new Set(reactions.map((reaction) => reaction.emoji))]
    .sort((a, b) => REACTIONS.indexOf(a as Reaction) - REACTIONS.indexOf(b as Reaction))
    .map((emoji) => {
      const chose = reactions.filter((reaction) => reaction.emoji === emoji);
      return { emoji, people: chose.map(nameOf), botsOnly: chose.every((reaction) => reactorBotId(reaction.by)), fresh: chose.some((reaction) => (reaction.at ?? 0) > justNow) };
    });
  return (
    <div role="group" aria-label={t("chat.reactions")} data-copy-skip={float ? "" : undefined}
      className={cn("flex flex-wrap gap-1", float ? cn("absolute -top-[22px] z-[1]", align === "end" ? "-start-4" : "-end-4") : cn("mt-1", align === "end" ? "justify-end" : "justify-start"))}>
      {shown.map(({ emoji, people, botsOnly, fresh }) => {
        const label = t("chat.reaction.chip", { reaction: labelOf(emoji), people: people.join(", ") });
        const chip = float
          ? cn("chat-reaction-pill flex h-[30px] items-center rounded-full bg-composer px-[7px] text-[12px] leading-4 text-ink/[0.68]", fresh && "chat-reaction-pop")
          : cn(
            "flex items-center gap-1 rounded-full border border-transparent px-2 py-0.5 text-[13px] leading-5",
            fresh && "animate-pop-in",
            mine === emoji ? "bg-ink/[0.08]" : "bg-panel",
          );
        const face = (
          <>
            <span aria-hidden="true" className={float ? "text-[16px] leading-4" : undefined}>{emoji}</span>
            {people.length > 1 && <span aria-hidden="true" className="text-[12px] tabular-nums text-ink-secondary">{people.length}</span>}
          </>
        );
        return canReact && !botsOnly && Object.hasOwn(LABEL, emoji) ? (
          <button key={emoji} type="button" aria-pressed={mine === emoji} aria-label={label} title={people.join(", ")}
            onClick={() => react(emoji as Reaction)}
            className={cn(chip, float ? "composer-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus" : "hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
            {face}
          </button>
        ) : (
          <span key={emoji} role="img" aria-label={label} title={people.join(", ")} className={chip}>{face}</span>
        );
      })}
    </div>
  );
}
