import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LocaleKey } from "@/locales";
import { localSetupImport } from "@/lib/setup-import";
import { arrivalFailed, dismissArrival, noteArrival, useNotesArrival, useNotesWork, type NotesVia } from "@/lib/notes-arrival";
import { bringOfferedNotesIn, dismissNotesOffer, notesOfferLine, useNotesOffer, copyNotesPrompt, importNotes, notesWatch, takeNotesFromDownloads, WATCH_EVERY_MS, isNotesPrompt, notesErrorLine, notesOutcomeLine, scheduleNotesReminder, stopWaiting, useNotesWaiting } from "@/lib/assistant-notes";
import { myDefaultBot } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { Notice } from "@/components/molecules/Notice";

export type NotesSay = (line: string, state: "working" | "done" | "failed") => void;

export function useNotesIntake() {
  const { state, dispatch } = useStore();
  const firstBotId = myDefaultBot(state.bots)?.id ?? null;
  return useCallback((text: string, say?: NotesSay, via: NotesVia = "paste", chatBot?: string | null) => {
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
  useLayoutEffect(() => { context.current = { bots: state.bots, aboutMe: state.config?.profile?.aboutMe ?? "", firstBotId, dispatch }; });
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

export function NotesWaitingLine({ botId }: { botId: string | undefined }) {
  const { state, dispatch } = useStore();
  const waiting = useNotesWaiting();
  const arrival = useNotesArrival();
  const offered = useNotesOffer();
  const first = myDefaultBot(state.bots);
  const working = useNotesWork(first?.id);
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!botId) return null;
  if (arrival && (arrival.botId ?? first?.id) === botId) {
    return (
      <div data-notes-arrived={arrival.failed ? "failed" : arrival.via} className="mb-2">
        <Notice tone={arrival.failed ? "danger" : "info"} isWorking={!arrival.failed} dismissLabel={t("composer.notes.dismiss")} onDismiss={dismissArrival}>{arrival.failed ?? t(GOT[arrival.via])}</Notice>
      </div>
    );
  }
  if (offered && !working && botId === first?.id) {
    const bring = () => void bringOfferedNotesIn({ bots: state.bots, aboutMe: state.config?.profile?.aboutMe ?? "", firstBotId: first.id, dispatch });
    return (
      <div data-notes-offer="" className="mb-2">
        <Notice icon="file-list" actions={[{ label: t("composer.notes.offerBring"), "data-notes-bring": "", onClick: bring }]} dismissLabel={t("composer.notes.offerDismiss")} onDismiss={dismissNotesOffer}>{notesOfferLine(offered)}</Notice>
      </div>
    );
  }
  if (!waiting || working || botId !== first?.id) return null;
  const again = t("composer.notes.copyAgain"), done = t("composer.notes.copied"), notDone = t("common.copyFailed");
  const copyAgain = {
    label: copied === "copied" ? done : copied === "failed" ? notDone : again,
    otherLabels: [again, done, notDone],
    onClick: () => { void copyNotesPrompt().then((wasCopied) => setCopied(wasCopied ? "copied" : "failed")); },
  };
  return (
    <div data-notes-waiting="" className="mb-2">
      <Notice icon="clock" actions={[copyAgain]} dismissLabel={t("composer.notes.stopWaiting")} onDismiss={stopWaiting}>{t("composer.notes.waiting")}</Notice>
    </div>
  );
}
