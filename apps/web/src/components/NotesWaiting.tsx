import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, X } from "../icons";
import type { LocaleKey } from "@/locales";
import { localSetupImport } from "@/lib/setup-import";
import { arrivalFailed, dismissArrival, noteArrival, useNotesArrival, useNotesWork, type NotesVia } from "@/lib/notes-arrival";
import { bringOfferedNotesIn, dismissNotesOffer, notesOfferLine, useNotesOffer, copyNotesPrompt, importNotes, notesWatch, takeNotesFromDownloads, WATCH_EVERY_MS, isNotesPrompt, notesErrorLine, notesOutcomeLine, scheduleNotesReminder, stopWaiting, useNotesWaiting } from "@/lib/assistant-notes";
import { cn } from "@/lib/cn";
import { myDefaultBot } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { ELEVATED_FLOAT } from "./elevated";

export type NotesSay = (line: string, state: "working" | "done" | "failed") => void;

export function useNotesIntake() {
  const { state, dispatch } = useStore();
  const firstBotId = myDefaultBot(state.bots)?.id ?? null;
  return useCallback((text: string, say?: NotesSay, via: NotesVia = "paste", chatBot?: string | null) => {
    // the chat it was pasted or dropped into; a group's or none is the first bot's
    const here = (chatBot && state.bots.some((bot) => bot.id === chatBot) ? chatBot : null) ?? firstBotId;
    if (isNotesPrompt(text)) {
      if (say) say(t("composer.notes.error.prompt"), "failed");
      else { noteArrival(via, here); arrivalFailed(t("composer.notes.error.prompt")); }
      return;
    }
    if (say) say(t("composer.notes.working"), "working");
    else noteArrival(via, here);
    const chatBotId = say ? null : here;
    void importNotes(text, { bots: state.bots, aboutMe: state.config?.profile?.aboutMe ?? "", firstBotId, chatBotId, dispatch }, { via })
      .then((outcome) => say?.(notesOutcomeLine(outcome), outcome.failed.length || outcome.lost?.length ? "failed" : "done"),
        (cause: unknown) => (say ? say(notesErrorLine(cause), "failed") : arrivalFailed(notesErrorLine(cause))));
  }, [state.bots, state.config?.profile?.aboutMe, firstBotId, dispatch]);
}

export function useNotesFromDownloads() {
  const { state, dispatch } = useStore();
  const firstBotId = myDefaultBot(state.bots)?.id ?? null;
  const context = useRef({ bots: state.bots, aboutMe: "", firstBotId, dispatch });
  context.current = { bots: state.bots, aboutMe: state.config?.profile?.aboutMe ?? "", firstBotId, dispatch };
  const local = Boolean(state.config) && localSetupImport();
  useEffect(() => {
    if (!local) return;
    let busy = false;
    const timer = setInterval(() => {
      const watch = notesWatch();
      if (busy || !watch || Date.now() > watch.until) return;
      busy = true;
      void takeNotesFromDownloads(context.current).finally(() => { busy = false; });
    }, WATCH_EVERY_MS);
    return () => clearInterval(timer);
  }, [local]);
}

export function useNotesReminder() {
  const { state, dispatch } = useStore();
  const waiting = useNotesWaiting();
  const firstBotId = myDefaultBot(state.bots)?.id;
  useEffect(() => {
    if (!waiting || waiting.reminded || !firstBotId) return;
    return scheduleNotesReminder(() => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      try {
        new Notification(t("composer.notes.remindTitle"), { body: t("composer.notes.remindBody"), tag: "tako:notes", silent: true }).onclick = () => {
          window.focus();
          dispatch({ type: "select", id: firstBotId });
        };
      } catch {}
    });
  }, [waiting, firstBotId, dispatch]);
}

const GOT: Record<NotesVia, LocaleKey> = { downloads: "composer.notes.got.downloads", drop: "composer.notes.got.drop", paste: "composer.notes.got.paste" };

const cardClass = cn("mb-2 flex items-center gap-2 rounded-[14px] py-1.5 pe-1.5 ps-3 text-[13px] leading-[18px] text-ink-secondary", ELEVATED_FLOAT);
const xClass = "grid size-7 shrink-0 place-items-center rounded-full text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none";

export function NotesWaitingLine({ botId }: { botId: string | undefined }) {
  const { state, dispatch } = useStore();
  const waiting = useNotesWaiting();
  const arrival = useNotesArrival();
  const offered = useNotesOffer();
  const first = myDefaultBot(state.bots);
  const working = useNotesWork(first?.id);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!botId) return null;
  if (arrival && (arrival.botId ?? first?.id) === botId) {
    return (
      <div data-notes-arrived={arrival.failed ? "failed" : arrival.via} role="status" aria-live="polite" className={cardClass}>
        {arrival.failed
          ? <CircleAlert size={14} aria-hidden="true" className="shrink-0" />
          : <span aria-hidden="true" className="funnel-wait inline-block size-1.5 shrink-0 rounded-full bg-ink/60" />}
        <span className="min-w-0 flex-1 text-pretty">{arrival.failed ?? t(GOT[arrival.via])}</span>
        <button type="button" data-notes-dismiss="" onClick={dismissArrival} aria-label={t("composer.notes.dismiss")} title={t("composer.notes.dismiss")} className={xClass}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }
  if (offered && !working && botId === first?.id) {
    const bring = () => void bringOfferedNotesIn({ bots: state.bots, aboutMe: state.config?.profile?.aboutMe ?? "", firstBotId: first.id, dispatch });
    return (
      <div data-notes-offer="" role="status" aria-live="polite" className={cardClass}>
        <span className="min-w-0 flex-1 text-pretty">{notesOfferLine(offered)}</span>
        <button type="button" data-notes-bring="" onClick={bring}
          className="shrink-0 rounded-full px-2 py-1 text-ink transition-colors hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
          {t("composer.notes.offerBring")}
        </button>
        <button type="button" data-notes-dismiss="" onClick={dismissNotesOffer} aria-label={t("composer.notes.offerDismiss")} title={t("composer.notes.offerDismiss")} className={xClass}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }
  if (!waiting || working || botId !== first?.id) return null;
  return (
    <div data-notes-waiting="" className={cardClass}>
      <span aria-hidden="true" className="funnel-wait inline-block size-1.5 shrink-0 rounded-full bg-ink/60" />
      <span className="min-w-0 flex-1 text-pretty">{t("composer.notes.waiting")}</span>
      <button type="button" data-notes-copy="" onClick={() => void copyNotesPrompt().then(setCopied)}
        className="shrink-0 rounded-full px-2 py-1 text-ink transition-colors hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
        {copied ? t("composer.notes.copied") : t("composer.notes.copyAgain")}
      </button>
      <button type="button" data-notes-stop="" onClick={stopWaiting} aria-label={t("composer.notes.stopWaiting")} title={t("composer.notes.stopWaiting")} className={xClass}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
