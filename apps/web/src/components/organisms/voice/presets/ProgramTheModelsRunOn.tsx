import { useContext, useRef, useState } from "react";

import type { WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { Button } from "@/components/atoms/Button";
import { rowCls, rowEndCls, RowText } from "@/components/molecules/Row";
import { HardDrive } from "@/icons/index";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { secondLine, Warning } from "../choose/ModelRow";
import { cancelDownload, downloadSize, useModelsOnThisComputer } from "../choose/services";
import { DownloadBar, megabytes } from "./DownloadBar";
import { downloadWhatItMisses, missesOnlyTheProgram, modelOnThisComputer, programItMisses, type ListedPart, type Offer } from "./part-list";
import { CalmUntilInUse, PartSize } from "./PartRow";

const BOTH_LISTED_PARTS = ["hears", "speaks"] as const;

export function ProgramTheModelsRunOn({ preset, offers }: { preset: WirePreset; offers: Readonly<Record<ListedPart, readonly Offer[]>> | null | undefined }) {
  const hereNow = useModelsOnThisComputer();
  const [refusal, setRefusal] = useState<string | null>(null);
  const calmUntilInUse = useContext(CalmUntilInUse);
  const missing = programItMisses(preset), shownOnThisVisit = useRef<{ bytes: number } | null>(null), waitedForOnThisVisit = useRef(new Set<string>());
  if (missing) shownOnThisVisit.current = missing;
  const need = missing ?? shownOnThisVisit.current;
  if (!need || "live" in preset.parts) return null;
  const parts = preset.parts;
  const itsModels = BOTH_LISTED_PARTS.flatMap((part) => {
    const picked = modelOnThisComputer(offers?.[part] ?? [], parts[part]);
    return picked ? hereNow.filter(({ id }) => id === picked.onComputer?.downloadedAs) : [];
  });
  const programFiles = [...new Map(itsModels.flatMap(({ runsOn }) => runsOn.map((file) => [file.path, file] as const))).values()];
  for (const { path, bytesLeft } of programFiles) if (bytesLeft > 0) waitedForOnThisVisit.current.add(path);
  const waitedFor = programFiles.filter(({ path }) => waitedForOnThisVisit.current.has(path));
  const whole = waitedFor.reduce((sum, { bytes }) => sum + bytes, 0), received = waitedFor.reduce((sum, { bytes, bytesLeft }) => sum + bytes - bytesLeft, 0);
  const arrivingWith = itsModels.filter(({ state }) => state.phase === "downloading");
  const soFar = { done: megabytes(received), size: downloadSize(whole) };
  const downloading = arrivingWith.length > 0 ? t("voice.parts.downloading", soFar) : undefined;
  const waitOnlyForIt = itsModels.filter(({ state, bytes }) => (state.phase === "failed" || state.phase === "unfinished" || state.phase === "downloading") && state.received >= bytes);
  const failed = waitOnlyForIt.flatMap(({ state }) => (state.phase === "failed" ? [state] : []))[0];
  const stopped = downloading ? undefined
    : failed ? <Warning>{t(failed.offline ? "voice.parts.downloadOffline" : "voice.parts.downloadFailed", soFar)}</Warning>
    : waitOnlyForIt.length > 0 && received > 0 ? secondLine(t("voice.parts.downloadStopped", soFar)) : undefined;
  const onlyTheProgramIsLeft = missesOnlyTheProgram(preset) || waitOnlyForIt.length > 0;
  const calm = calmUntilInUse && !downloading && !stopped;
  const said = (cause: unknown) => setRefusal(friendlyError(cause));
  const offersDownload = onlyTheProgramIsLeft && !downloading && !calm && !phoneApp();
  return (
    <div data-setting-row="" data-voice-program-line="" className={cn(rowCls, "min-h-[52px] gap-x-3 max-sm:flex-wrap")}>
      <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary"><HardDrive size={15} /></span>
      <RowText title={t("voice.files.program")} hint={refusal ? <Warning>{refusal}</Warning> : !missing ? secondLine(t("voice.local.downloaded")) : stopped ?? (calm ? undefined : secondLine(downloading ?? downloadSize(need.bytes)))} />
      {missing && (calm || (onlyTheProgramIsLeft && (downloading || offersDownload))) && (
        <div className={cn(rowEndCls, "max-sm:basis-full")}>
          {calm && <PartSize>{downloadSize(need.bytes)}</PartSize>}
          {onlyTheProgramIsLeft && downloading && <DownloadBar received={received} whole={whole} says={downloading} />}
          {onlyTheProgramIsLeft && downloading && <Button size="row" data-voice-program-cancel="" onClick={() => { setRefusal(null); Promise.all(arrivingWith.map(({ id }) => cancelDownload(id))).catch(said); }}>{t("voice.key.cancel")}</Button>}
          {offersDownload && <Button size="row" data-voice-program-download="" onClick={() => { setRefusal(null); downloadWhatItMisses(preset).catch(said); }}>{t(!stopped ? "voice.local.download" : received > 0 ? "voice.parts.resume" : "voice.parts.tryAgain")}</Button>}
        </div>
      )}
    </div>
  );
}
