import { createContext, useContext, useId, useState, type ReactNode } from "react";

import { AudioLines, Mic, Sparkle } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Badge } from "@/components/atoms/Badge";
import { Button } from "@/components/atoms/Button";
import { rowCls, rowEndCls, RowText } from "@/components/molecules/Row";
import { secondLine, Warning } from "@/components/organisms/voice/choose/ModelRow";
import { ServiceLogo } from "@/components/organisms/voice/choose/ServiceLogo";
import { serviceName, type KeyedServiceId, type ServiceId } from "@/components/organisms/voice/choose/services";

export type Part = "hears" | "thinks" | "speaks";
export const PARTS: readonly Part[] = ["hears", "thinks", "speaks"];

const JOINED_BELOW = "after:absolute after:left-1/2 after:top-[calc(50%+15px)] after:-bottom-[calc(var(--row-y,6px)+1px)] after:w-px after:-translate-x-1/2 after:bg-ink/20";
const JOINED_ABOVE = "before:absolute before:left-1/2 before:bottom-[calc(50%+15px)] before:-top-[calc(var(--row-y,6px)+1px)] before:w-px before:-translate-x-1/2 before:bg-ink/20";

const JOINED_PAST_THE_BUTTONS = "max-sm:relative max-sm:before:absolute max-sm:before:start-[15px] max-sm:before:-translate-x-1/2 rtl:max-sm:before:translate-x-1/2 max-sm:before:top-[calc(var(--row-y,6px)-7px)] max-sm:before:-bottom-[calc(var(--row-y,6px)+1px)] max-sm:before:w-px max-sm:before:bg-ink/20";

const LOOKS = {
  hears: { icon: Mic, title: "voice.parts.hears", hint: "voice.models.hearingHint", joined: JOINED_BELOW },
  thinks: { icon: Sparkle, title: "voice.parts.thinks", hint: "voice.models.answeringHint", joined: cn(JOINED_ABOVE, JOINED_BELOW) },
  speaks: { icon: AudioLines, title: "voice.parts.speaks", hint: "voice.models.voiceHint", joined: JOINED_ABOVE },
} as const;

export const DownloadsWithThePagesOwnButton = createContext(false);
export const CalmUntilInUse = createContext(false);

const InColumns = createContext(false);

const PartsThatWarned = createContext<Set<Part | "dictation"> | null>(null);

export function KeepsRoomForWarnings({ children }: { children: ReactNode }) {
  const [warned] = useState(() => new Set<Part | "dictation">());
  return <PartsThatWarned.Provider value={warned}>{children}</PartsThatWarned.Provider>;
}

export function PartsInColumns({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div data-voice-parts-in-columns="" className={cn("flex flex-col sm:grid sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] sm:[&>*]:col-span-full", className)}>
      <InColumns.Provider value>{children}</InColumns.Provider>
    </div>
  );
}

const ROW_IN_COLUMNS = cn(
  "sm:grid sm:grid-cols-subgrid",
  "sm:[&:not(:has(>:last-child>:nth-child(2)))>:nth-child(2)]:col-span-3",
  "sm:[&:has(>:last-child>:nth-child(2)):not(:has(>:last-child>:nth-child(3)))>:nth-child(2)]:col-span-2",
);
const END_IN_COLUMNS = "sm:contents sm:[&>*]:justify-self-end sm:[&>:last-child]:col-start-5 sm:[&>:nth-last-child(2)]:col-start-4 sm:[&>:nth-last-child(3)]:col-start-3";

export const partTitle = (part: Part): string => t(LOOKS[part].title);

export function PartRow({ part, subtitle, warning, tag, joins = true, children }: { part: Part; subtitle?: ReactNode; warning?: string; tag?: string; joins?: boolean; children?: ReactNode }) {
  const titleId = useId();
  const { icon: Icon, hint, joined } = LOOKS[part];
  const inColumns = useContext(InColumns);
  const warnedOnThisPage = useContext(PartsThatWarned), row = joins ? part : "dictation";
  if (warning) warnedOnThisPage?.add(row);
  const line = warning ? <Warning>{warning}</Warning> : subtitle ?? secondLine(t(hint));
  return (
    <div role="group" aria-labelledby={titleId} data-setting-row="" data-voice-part={part} className={cn(rowCls, "min-h-[52px] gap-x-2 max-sm:flex-wrap", inColumns && ROW_IN_COLUMNS)}>
      <span aria-hidden="true" className={cn("relative me-1 flex w-[30px] shrink-0 items-center justify-center self-stretch", joins && joined)}>
        <span className="flex size-[30px] items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary"><Icon size={16} /></span>
      </span>
      <RowText title={tag ? <span className="flex items-center gap-2">{partTitle(part)}<Badge className="-my-px">{tag}</Badge></span> : partTitle(part)} hint={warnedOnThisPage?.has(row) ? <span className="block max-sm:min-h-[2lh]">{line}</span> : line} titleId={titleId} />
      <div className={cn(rowEndCls, "max-sm:basis-full sm:max-w-[60%]", joins && part !== "speaks" && JOINED_PAST_THE_BUTTONS, inColumns && END_IN_COLUMNS)}>{children}</div>
    </div>
  );
}

export function PartValue({ mark, name }: { mark?: ReactNode; name: string }) {
  return (
    <span data-voice-part-value="" className="flex min-w-0 items-center gap-1.5 text-label tracking-[0.015em] text-ink">
      {mark && <span className="flex size-4 shrink-0 items-center justify-center">{mark}</span>}
      <span title={name} className="min-w-0 truncate">{name}</span>
    </span>
  );
}

export const PartSize = ({ children }: { children: string }) => <span data-voice-part-size="" className="shrink-0 text-label tabular-nums text-ink-secondary">{children}</span>;

export type AddKey = (service: KeyedServiceId) => void;

export function ListeningOrSpeakingRow({ part, from, name, size, keyMissing, cannotRunHere, onAddKey }: {
  part: "hears" | "speaks";
  from: ServiceId;
  name: string | undefined;
  size: string | null;
  keyMissing: boolean;
  cannotRunHere: boolean;
  onAddKey?: AddKey;
}) {
  const addsKey = keyMissing && onAddKey && from !== "local" ? () => onAddKey(from) : null;
  const missing = keyMissing ? t(part === "hears" ? "voice.parts.needsKeyToHear" : "voice.parts.needsKeyToSpeak", { service: serviceName(from) })
    : cannotRunHere ? t("voice.presets.notForThisComputer") : undefined;
  return (
    <PartRow part={part} warning={missing}>
      {size && !cannotRunHere && <PartSize>{size}</PartSize>}
      {addsKey && <Button size="row" data-voice-part-add-key={from} onClick={addsKey}>{t("voice.key.add")}</Button>}
      <PartValue mark={<ServiceLogo id={from} size={14} />} name={name ?? serviceName(from)} />
    </PartRow>
  );
}

export function LiveRows({ service, warning, children }: { service: string; warning?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={t("voice.presets.wholeWith", { service })} data-voice-live-rows="" className="flex items-stretch [--row-radius:0px] max-sm:flex-col">
      <div className="flex min-w-0 flex-1 flex-col">
        <InColumns.Provider value={false}>{PARTS.map((part) => <PartRow key={part} part={part} warning={part === "thinks" ? warning : undefined} />)}</InColumns.Provider>
      </div>
      <div data-voice-live-model="" className="flex shrink-0 items-center pe-[var(--row-x,8px)] max-sm:flex-col max-sm:items-stretch max-sm:pe-0">
        <span aria-hidden="true" className="my-[26px] w-3 self-stretch rounded-e-[8px] border border-s-0 border-ink/25 max-sm:hidden" />
        <span aria-hidden="true" className="h-px w-3 bg-ink/25 max-sm:hidden" />
        <span className="list-row flex min-w-0 items-center gap-2 ps-1.5 max-sm:min-h-[52px] max-sm:justify-end max-sm:rounded-(--row-radius,8px) max-sm:bg-(--row-fill,transparent) max-sm:px-[var(--row-x,8px)] max-sm:py-[var(--row-y,6px)]">{children}</span>
      </div>
    </div>
  );
}
