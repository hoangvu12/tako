import { use } from "react";

import { ButtonMark } from "@/components/atoms/Button";
import { Icon } from "@/components/atoms/icons/Icon";
import { InDrawer } from "@/components/molecules/Window";
import { Check, Monitor } from "@/icons/index";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { downloadedSoFar, downloadSize, serviceName, useVoiceSettings, type ModelOnThisComputer } from "../choose/services";
import { ServiceLogo } from "../choose/ServiceLogo";
import { languagesIn, whatACopyingModelSpeaks } from "./hearing-languages";
import { OWN_SERVER, type ListedRow } from "./part-list";

export const BEFORE_THE_NAME = "shrink-0 drawer:me-4";
const UNDER_THE_NAMES = "relative col-start-2 min-w-0 flex-1 drawer:ms-13";
const AT_THE_END = "relative shrink-0 justify-self-end whitespace-nowrap text-ink-secondary drawer:order-last drawer:text-lead";
const SECOND_LINE = "block text-pretty text-[12px] leading-4 text-ink-secondary drawer:text-body";

const DownloadPill = ({ children }: { children: string }) => <ButtonMark data-voice-part-list-download="" className="justify-self-end drawer:order-last">{children}</ButtonMark>;
export const Tick = () => <Check size={use(InDrawer) ? 20 : 14} className="relative col-start-5 shrink-0 justify-self-end text-accent-text" aria-hidden="true" />;
const Chevron = ({ open, dimmed = false }: { open: boolean; dimmed?: boolean }) => <Icon name={open ? "chevron-down" : "chevron-right"} size={10} className={cn("shrink-0 text-ink-secondary", dimmed && "opacity-50")} />;

const DOWNLOADS_WITH = { missing: "voice.local.download", unfinished: "voice.parts.resume", failed: "voice.parts.tryAgain" } as const;

function OnComputerState({ model }: { model: Extract<ListedRow, { kind: "on-computer" }>["model"] }) {
  const { bytes, state } = model.onComputer ?? { bytes: 0, state: { phase: "ready" as const } };
  if (state.phase === "ready") return <span className={AT_THE_END}>{t("voice.local.downloaded")}</span>;
  if (state.phase === "downloading") return <span className={cn(AT_THE_END, "tabular-nums")}>{downloadedSoFar(state.received, bytes)}</span>;
  return <DownloadPill>{t(DOWNLOADS_WITH[state.phase])}</DownloadPill>;
}

function LanguageFileState({ state: { phase } }: Pick<ModelOnThisComputer, "state">) {
  if (phase === "ready") return <span className={AT_THE_END}>{t("voice.local.downloaded")}</span>;
  if (phase === "downloading") return <ButtonMark data-voice-part-list-cancel="" className="justify-self-end drawer:order-last">{t("voice.key.cancel")}</ButtonMark>;
  return <DownloadPill>{t(DOWNLOADS_WITH[phase])}</DownloadPill>;
}

export const opensOf = (row: ListedRow): boolean => row.kind === "add-language" || ((row.kind === "service" || row.kind === "on-computer") && row.opens);
export const isOpen = (row: ListedRow): boolean => "open" in row && row.open;
export const isStrayClick = (row: ListedRow, on: EventTarget | null): boolean => on !== null && row.kind === "language-file" && row.file.state.phase === "downloading" && !(on instanceof Element && on.closest("[data-voice-part-list-cancel]"));

function linesUnder({ model, offer }: Extract<ListedRow, { kind: "on-computer" }>, language: string): string[] {
  const { line, onComputer } = model;
  const limits = [onComputer?.notForCommercialUse && t("voice.models.notCommercial"), onComputer?.slowWithoutGpu && t("voice.models.slowWithoutGpu")].filter((one) => typeof one === "string");
  return [...(onComputer?.copiesVoices ? [whatACopyingModelSpeaks(model, offer.models, language, activeLocale())] : line ? [t(`voice.models.${line}`)] : []), ...limits];
}

export function RowBody({ row, reading }: { row: ListedRow; reading: boolean }) {
  const isInDrawer = use(InDrawer), language = useVoiceSettings().voice?.language ?? "auto";
  if (row.kind === "on-computer") {
    const { onComputer } = row.model, size = onComputer && (row.opens || onComputer.state.phase !== "downloading") ? downloadSize(onComputer.bytes) : null;
    const says = size && row.opens ? t("voice.parts.sizePerLanguage", { size }) : size;
    return (
      <>
        <span className={cn("relative flex size-6 items-center justify-center", BEFORE_THE_NAME)}><Monitor size={14} className="text-ink-secondary" aria-hidden="true" /></span>
        <span className="relative min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="flex min-w-0 items-center gap-x-2"><span className="min-w-0 truncate">{row.model.name}</span>{row.opens && <Chevron open={row.open} />}</span>
            {isInDrawer && says && <span className="text-body text-ink-secondary tabular-nums">{says}</span>}
          </span>
          {linesUnder(row, language).map((words) => <span key={words} data-voice-part-list-hint="" className={SECOND_LINE}>{words}</span>)}
        </span>
        {!isInDrawer && <span data-voice-part-list-size="" className={cn(AT_THE_END, "tabular-nums", row.open && "max-sm:col-span-2")}>{says}</span>}
        {!row.open && <OnComputerState model={row.model} />}
      </>
    );
  }
  if (row.kind === "language-file") {
    const { bytes, state } = row.file;
    return (
      <>
        <span className={cn(UNDER_THE_NAMES, "text-pretty")}>{languagesIn(row.file, activeLocale())}</span>
        <span data-voice-part-list-size="" className={cn(AT_THE_END, "tabular-nums")}>{"received" in state ? downloadedSoFar(state.received, bytes) : downloadSize(bytes)}</span>
        <LanguageFileState state={state} />
      </>
    );
  }
  if (row.kind === "add-language") {
    return (
      <>
        <span className={cn(UNDER_THE_NAMES, "flex items-center gap-x-2 text-ink-secondary")}><span className="min-w-0 text-pretty">{t("voice.parts.addLanguage")}</span><Chevron open={row.open} /></span>
        <span className={cn(AT_THE_END, "col-span-2 tabular-nums")}>{t("voice.parts.languagesToPick", { count: String(row.count) })}</span>
      </>
    );
  }
  if (row.kind === "language") {
    return (
      <>
        <span className={cn(UNDER_THE_NAMES, "text-pretty ps-3")}>{row.language.name}</span>
        <span data-voice-part-list-size="" className={cn(AT_THE_END, "tabular-nums")}>{downloadSize(row.language.file.bytes)}</span>
        <DownloadPill>{t("voice.local.download")}</DownloadPill>
      </>
    );
  }
  if (row.kind === "service") {
    return (
      <>
        <span className={cn("relative", BEFORE_THE_NAME)}><ServiceLogo id={row.offer.from} size={16} /></span>
        <span className="relative col-span-3 flex min-w-0 flex-1 items-center gap-x-2.5 drawer:contents">
          <span className="relative flex min-w-0 flex-1 items-center gap-x-2 max-sm:flex-wrap">
            <span className="shrink-0">{serviceName(row.offer.from)}</span>
            {row.opens && <span className="flex shrink-0 sm:order-last"><Chevron open={row.open} dimmed={reading} /></span>}
            <span data-voice-part-list-model="" className="min-w-0 truncate text-ink-secondary max-sm:basis-full drawer:text-body">{row.shows}</span>
          </span>
          <span data-voice-part-list-key="" className={cn(AT_THE_END, "drawer:empty:hidden")}>{row.offer.from === OWN_SERVER ? null : t(row.offer.hasKey ? "voice.key.added" : "voice.key.add")}</span>
        </span>
      </>
    );
  }
  if (row.kind === "unread") {
    return (
      <>
        <span role="alert" className={cn(UNDER_THE_NAMES, "col-span-2 text-pretty text-ink-secondary")}>{t("voice.models.unreadCalls")}</span>
        <span className={cn(AT_THE_END, "text-ink")}>{t("common.tryAgain")}</span>
      </>
    );
  }
  const isRecommended = row.model.id === row.offer.recommended.id;
  return (
    <>
      <span className={cn(UNDER_THE_NAMES, "truncate", isRecommended ? "col-span-2" : "col-span-3")}>{row.model.name}</span>
      {isRecommended && <span className={cn(AT_THE_END, "text-[12px] leading-4 text-ink-tertiary drawer:text-body")}>{t("voice.models.recommended")}</span>}
    </>
  );
}
