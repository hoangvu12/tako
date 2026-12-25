// Settings > Voice, "On this computer": the chosen speech model's download, made only when the person asks for it.
import { useEffect, useState } from "react";
import { CircleAlert } from "../icons";
import { t } from "@/lib/i18n";
import { formatBytes } from "@/lib/format-bytes";
import { NO_HEARING, hearsLanguage, isHearModel, listHearModels, prepareHearModel, removeHearModel, type HearList, type HearModelId } from "@/lib/voice-input/local-hearing";
import { NoteRow } from "./ListRows";
import { SettingRow } from "./SettingsPrimitives";

const POLL_MS = 1_000;
const FAILED_CHECKS_IN_A_ROW = 10;

export function hearModelLabel(model: string): string {
  return isHearModel(model) ? t(`settings.voice.local.${model}`) : model;
}

function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

export function VoiceLocalModelRow({ model, language }: { model: HearModelId; language: string }) {
  const [list, setList] = useState<HearList | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [isLost, setLost] = useState(false);
  const [tick, setTick] = useState(0);
  const found = list?.models.find((entry) => entry.id === model);
  const phase = found?.state.phase ?? "missing";
  const state = isLost && phase === "downloading" ? "missing" : phase;

  useEffect(() => {
    let live = true;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkAgain = () => { timer = setTimeout(check, POLL_MS); };
    const check = () => void listHearModels().then((next) => {
      if (!live) return;
      failures = 0;
      setLost(false);
      setList(next);
      if (next.models.some((entry) => entry.id === model && entry.state.phase === "downloading")) checkAgain();
    }, () => {
      if (!live) return;
      failures += 1;
      setList((last) => last ?? NO_HEARING);
      if (failures < FAILED_CHECKS_IN_A_ROW) checkAgain();
      else setLost(true);
    });
    check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [tick, model]);

  const act = async (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await run();
    } catch (cause) {
      console.warn("voice model", cause);
      setProblem(t("settings.voice.local.failed"));
    } finally {
      setBusy(false);
      setTick((value) => value + 1);
    }
  };

  if (!list) return null;
  if (!list.available || !found) return <NoteRow>{t("settings.voice.local.unavailable")}</NoteRow>;

  const percent = found.state.phase === "downloading" && found.state.total ? Math.floor((found.state.received / found.state.total) * 100) : 0;
  const subtitle = state === "ready" ? t("settings.voice.local.ready")
    : state === "downloading" ? t("settings.voice.local.downloading", { percent: String(percent) })
      : t("settings.voice.local.missing", { size: formatBytes(found.bytes) });
  const deaf = language && !hearsLanguage(found, language) ? languageName(language) : null;

  return (
    <>
      <SettingRow
        title={t("settings.voice.local.model")}
        subtitle={subtitle}
        message={(problem || isLost || found.state.phase === "failed") && (
          <p role="alert" className="flex gap-1.5 text-[12px] leading-4 text-danger">
            <CircleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
            <span>{t("settings.voice.local.failed")}</span>
          </p>
        )}
      >
        <span data-voice-local-model={model} data-voice-local-state={state} className="flex items-center gap-2">
          {state === "ready" && model === "parakeet-v3" && (
            <button type="button" className="ui-button" disabled={busy} onClick={() => void act(() => removeHearModel(model))}>{t("settings.voice.local.remove")}</button>
          )}
          {state !== "ready" && (
            <button type="button" data-voice-local-download="" className="ui-button" disabled={busy || state === "downloading"} onClick={() => void act(() => prepareHearModel(model))}>
              {t("settings.voice.local.download")}
            </button>
          )}
        </span>
      </SettingRow>
      {deaf && <NoteRow>{t("settings.voice.local.language", { language: deaf })}</NoteRow>}
    </>
  );
}
