import { useState, type ReactNode } from "react";

import type { ModelUse, VoiceModel, VoiceModels, VoiceServiceId } from "../../../../../../packages/shared/voice-services";
import { TriangleAlert } from "../../../icons";
import { activeLocale, t } from "@/lib/i18n";
import { SettingRow } from "../../SettingsPrimitives";
import { SettingsSelect, type SettingsSelectOption } from "../../SettingsSelect";
import { readModelsAgain, serviceName, showModelPicked, useModels, useVoiceSettings } from "./services";

const ONE_MODEL_HEARS_AND_SPEAKS = { deepgram: false, elevenlabs: false, gemini: true, openai: true, xai: true } as const satisfies Record<VoiceServiceId, boolean>;

const WORDS = {
  answering: { title: "voice.models.answering", hint: "voice.models.answeringHint" },
  whole: { title: "voice.models.whole", hint: "voice.models.wholeHint" },
  voice: { title: "voice.models.voice", hint: "voice.models.voiceHint" },
  hearing: { title: "voice.models.hearing", hint: "voice.models.hearingHint" },
} as const;

export const usd = (amount: number): string => new Intl.NumberFormat(activeLocale(), { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(amount);

export function Warning({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="flex items-start gap-1.5 text-ink">
      <span className="flex h-[1lh] shrink-0 items-center"><TriangleAlert size={13} fill="currentColor" aria-hidden="true" className="text-warning" /></span>
      <span className="min-w-0">{children}</span>
    </span>
  );
}

type Listed = Extract<VoiceModels, { models: unknown }>;

function optionsOf({ models, recommended }: Listed): SettingsSelectOption[] {
  const groups = [...new Set(models.flatMap((model) => (model.price ? [model.price.group] : [])))];
  const place = (model: VoiceModel) => (model.price ? groups.indexOf(model.price.group) : groups.length);
  const grouped = groups.length ? [...models].sort((one, two) => place(one) - place(two)) : models;
  return grouped.map((model, index) => ({
    value: model.id,
    label: model.name,
    ...(model.id === recommended ? { note: t("voice.models.recommended") } : {}),
    ...(groups.length && (index === 0 || place(model) !== place(grouped[index - 1]!))
      ? { startsGroup: model.price ? { label: model.price.group, end: t("voice.models.aMinute", { price: usd(model.price.usdPerMinute) }) } : { label: t("voice.models.otherGroup") } }
      : {}),
  }));
}

export function ModelRow({ id, use }: { id: VoiceServiceId; use: ModelUse }) {
  const list = useModels(id, use);
  const { save } = useVoiceSettings();
  const [reading, setReading] = useState(false);
  const words = WORDS[use === "answering" && ONE_MODEL_HEARS_AND_SPEAKS[id] ? "whole" : use];
  const title = t(words.title);
  const forDictation = use === "hearing";
  if (!list) return <SettingRow title={title} subtitle={t(words.hint)}>{null}</SettingRow>;
  if ("setInAgent" in list) {
    return (
      <SettingRow title={title} subtitle={t(words.hint)}>
        <span data-voice-model-set-in="" className="text-[13px] leading-[18px] text-ink-secondary">{t("voice.models.setIn", { agent: list.setInAgent.name })}</span>
      </SettingRow>
    );
  }
  const pick = async (model: string) => {
    const saved = model === list.recommended ? null : model;
    await save({ models: { [id]: { [use]: saved } } });
    showModelPicked(id, use, saved);
  };
  const readAgain = async () => {
    setReading(true);
    await readModelsAgain(id, use);
    setReading(false);
  };
  const warning = list.dropped
    ? t(forDictation ? "voice.models.droppedDictation" : "voice.models.droppedCalls", { service: serviceName(id), model: list.picked ?? "" })
    : list.trouble && t(forDictation ? "voice.models.unreadDictation" : "voice.models.unreadCalls");
  return (
    <SettingRow title={title} subtitle={warning ? <Warning>{warning}</Warning> : t(words.hint)}>
      {list.trouble && <button type="button" data-voice-models-again="" className="ui-button ui-button-pill shrink-0" disabled={reading} aria-busy={reading || undefined} onClick={() => void readAgain()}>{t("common.tryAgain")}</button>}
      <SettingsSelect data-settings-select={`voice-model-${use}`} aria-label={title} value={list.inUse} options={optionsOf(list)} reportsSamePick={list.dropped}
        className={list.trouble ? "opacity-50" : undefined} onChange={(event) => void pick(event.target.value)} />
    </SettingRow>
  );
}
