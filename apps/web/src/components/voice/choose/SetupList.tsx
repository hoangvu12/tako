import { useEffect, useRef, useState, type ReactNode } from "react";

import type { Voice, VoiceServiceId, VoiceServiceStatus } from "../../../../../../packages/shared/voice-services";
import { ChevronDown, CircleAlert, CircleCheck } from "../../../icons";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format-bytes";
import { t } from "@/lib/i18n";
import { GetKeyLink, KeyForm, SavedKey, useKeyEntry } from "./KeyBox";
import { ServiceLogo } from "./ServiceLogo";
import { cancelLocalVoice, downloadLocalVoice, removeLocalVoice, serviceName, type CallChoice, type LocalVoice } from "./services";
import { VoiceGrid } from "./VoiceGrid";

const LINE = "flex h-9 basis-full items-center gap-2 text-[13px] leading-[18px]";
const ROW_BUTTON = "ui-button ui-button-pill h-9 w-[108px] shrink-0";
const PANEL = "rounded-[22px] bg-[color-mix(in_srgb,var(--color-ink)_6%,var(--color-app))] p-3 shadow-[0_0_0_1px_var(--color-edge),0_18px_44px_-16px_#000e]";
const OPEN_ROWS_FIT = 6;
const MEGABYTE = 1024 * 1024;

function KeyLines({ service, voice, pickerOpen, onPicker }: {
  service: VoiceServiceStatus & { id: VoiceServiceId };
  voice: Voice | undefined;
  pickerOpen: boolean;
  onPicker: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const entry = useKeyEntry(service.id, () => setChanging(false));
  const name = serviceName(service.id);
  if (service.configured && !changing) {
    return (
      <>
        <div className={LINE}>
          <div className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] bg-app px-3">
            <SavedKey last4={service.last4} className="flex-1" />
            <span className="flex shrink-0 items-center gap-1.5 text-success"><CircleCheck size={13} fill="currentColor" aria-hidden="true" />{t("voice.key.works")}</span>
          </div>
          <button type="button" className={ROW_BUTTON} onClick={() => setChanging(true)}>{t("voice.key.change")}</button>
        </div>
        <div className={cn(LINE, "justify-between")}>
          <span className="text-ink-secondary">{t("voice.bot.voice")}</span>
          {voice && (
            <button type="button" data-voice-open="" aria-expanded={pickerOpen} onClick={onPicker}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-ink/8 ps-3 pe-2.5 text-ink outline-none hover:bg-ink/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-expanded:bg-ink/16">
              {voice.name}<ChevronDown size={12} aria-hidden="true" className="text-ink-secondary" />
            </button>
          )}
        </div>
      </>
    );
  }
  return (
    <>
      <div className={LINE}>
        <KeyForm id={service.id} entry={entry} action={t("voice.key.check")} busyAction={t("voice.key.checking")} buttonClassName="w-[108px]" autoFocus={changing} />
      </div>
      <div className={cn(LINE, "justify-between")}>
        {entry.problem
          ? <span role="alert" className="flex min-w-0 items-center gap-1.5 text-danger"><CircleAlert size={13} fill="currentColor" aria-hidden="true" className="shrink-0" /><span className="truncate">{entry.problem}</span></span>
          : <span role="status" className="text-ink-secondary">{entry.checking ? t("voice.key.asking", { service: name }) : ""}</span>}
        <GetKeyLink id={service.id} />
      </div>
    </>
  );
}

export function LocalLines({ local }: { local: LocalVoice }) {
  const [failed, setFailed] = useState(false);
  const act = (run: () => Promise<void>) => () => { setFailed(false); void run().catch(() => setFailed(true)); };
  const { model } = local;
  const size = formatBytes(local.size);
  let top: ReactNode;
  if ("received" in model) {
    top = (
      <>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={model.total} aria-valuenow={model.received} aria-label={t("voice.local.name")} className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/10">
          <span className="block h-full rounded-full bg-ink" style={{ width: `${model.total ? (model.received / model.total) * 100 : 0}%` }} />
        </div>
        <span className="shrink-0 ps-1 pe-1 tabular-nums text-ink-secondary">{t("voice.local.progress", { done: String(Math.round(model.received / MEGABYTE)), size })}</span>
        {model.phase === "downloading"
          ? <button type="button" className={ROW_BUTTON} onClick={act(cancelLocalVoice)}>{t("voice.key.cancel")}</button>
          : (
            <>
              <button type="button" data-voice-local-clear="" className={ROW_BUTTON} onClick={act(cancelLocalVoice)}>{t("voice.local.remove")}</button>
              <button type="button" data-voice-download="" className={cn(ROW_BUTTON, "ui-button-primary")} onClick={act(downloadLocalVoice)}>{t("voice.local.download")}</button>
            </>
          )}
      </>
    );
  } else if (model.phase === "ready") {
    top = (
      <>
        <span className="flex min-w-0 flex-1 items-center gap-2.5 text-ink-secondary">
          <span className="flex shrink-0 items-center gap-1.5 text-success"><CircleCheck size={13} fill="currentColor" aria-hidden="true" />{t("voice.local.downloaded")}</span>
          <span className="truncate">{t("voice.local.space", { size })}</span>
        </span>
        <button type="button" className={ROW_BUTTON} onClick={act(removeLocalVoice)}>{t("voice.local.remove")}</button>
      </>
    );
  } else {
    top = (
      <>
        <span role={failed ? "alert" : undefined} className={cn("min-w-0 flex-1 truncate", failed ? "text-danger" : "text-ink-secondary")}>
          {failed ? t("voice.local.failed") : t("voice.local.about", { size })}
        </span>
        <button type="button" data-voice-download="" className={cn(ROW_BUTTON, "ui-button-primary")} onClick={act(downloadLocalVoice)}>{t("voice.local.download")}</button>
      </>
    );
  }
  return (
    <>
      <div className={LINE}>{top}</div>
      <div className={cn(LINE, "text-ink-secondary")}>{t("voice.local.limits")}</div>
    </>
  );
}

export function SetupList({ services, local, picked, onPick, pickedServiceVoices, voice, onVoice }: {
  services: ReadonlyArray<VoiceServiceStatus & { id: VoiceServiceId }>;
  local: LocalVoice | null;
  picked: CallChoice;
  onPick: (id: CallChoice) => void;
  pickedServiceVoices: readonly Voice[];
  voice: string;
  onVoice: (voice: Voice) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => { setPickerOpen(false); }, [picked]);
  useEffect(() => {
    if (!pickerOpen) return;
    const away = (event: PointerEvent) => { if (!wrap.current?.querySelector("[data-voice-panel]")?.contains(event.target as Node) && !(event.target as Element).closest?.("[data-voice-open]")) setPickerOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setPickerOpen(false); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key, true); };
  }, [pickerOpen]);
  const rows: CallChoice[] = [...services.map(({ id }) => id), ...(local?.available ? ["local" as const] : [])];
  const inUse = pickedServiceVoices.find(({ id }) => id === voice) ?? pickedServiceVoices[0];
  return (
    <div ref={wrap} className="relative w-full text-start">
      <div role="radiogroup" aria-label={t("voice.setup.title")} data-voice-setup-list=""
        className={cn("flex h-[362px] flex-col overflow-y-auto rounded-2xl bg-ink/[0.045] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          rows.length > OPEN_ROWS_FIT && "[mask-image:linear-gradient(to_bottom,black_calc(100%-36px),transparent)]")}>
        {rows.map((id) => {
          const on = id === picked;
          const service = services.find((one) => one.id === id);
          return (
            <div key={id} data-voice-service={id} data-picked={on ? "" : undefined}
              className={cn("relative flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3", on ? "bg-ink/6 pb-2.5" : "hover:bg-ink/3")}>
              <ServiceLogo id={id} />
              <button type="button" role="radio" aria-checked={on} onClick={() => onPick(id)}
                className={cn("flex-1 cursor-pointer text-start text-[14px] font-medium leading-[44px] text-ink outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus", !on && "after:absolute after:inset-0 after:rounded-xl")}>
                {serviceName(id)}
              </button>
              <span aria-hidden="true" className={cn("size-4 shrink-0 rounded-full", on ? "shadow-[inset_0_0_0_5px_var(--color-ink)]" : "shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-ink)_40%,transparent)]")} />
              {on && (id === "local"
                ? local && <LocalLines local={local} />
                : service && <KeyLines key={id} service={service} voice={inUse} pickerOpen={pickerOpen} onPicker={() => setPickerOpen((open) => !open)} />)}
            </div>
          );
        })}
      </div>
      {pickerOpen && (
        <div data-voice-panel="" className={cn(PANEL, "absolute top-0 z-10 w-[420px] start-[calc(100%+12px)] max-[1360px]:start-0 max-[1360px]:w-full")}>
          <VoiceGrid voices={pickedServiceVoices} value={inUse?.id ?? ""} columns={2} height={338} onPick={onVoice} />
        </div>
      )}
    </div>
  );
}
