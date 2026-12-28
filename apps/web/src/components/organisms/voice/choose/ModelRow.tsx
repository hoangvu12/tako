import { useState, type ReactNode } from "react";

import type { SavedModelUse, VoiceModel, VoiceModels, VoiceServiceId } from "../../../../../../../packages/shared/voice-services";
import { TriangleAlert } from "@/icons/index";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";
import { Dropdown, type DropdownOption } from "@/components/molecules/Dropdown";
import { useModels, useVoiceSettings } from "./services";

const ONE_MODEL_HEARS_AND_SPEAKS = { deepgram: false, elevenlabs: false, gemini: true, openai: true, xai: true } as const satisfies Record<VoiceServiceId, boolean>;

const WORDS = {
  answering: { title: "voice.models.answering", hint: "voice.models.answeringHint" },
  whole: { title: "voice.models.whole", hint: "voice.models.wholeHint" },
  voice: { title: "voice.models.voice", hint: "voice.models.voiceHint" },
} as const;

const usd = (amount: number): string => new Intl.NumberFormat(activeLocale(), { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(amount);

export function Warning({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="flex items-start gap-1.5 text-ink">
      <span className="flex h-[1lh] shrink-0 items-center"><TriangleAlert size={13} fill="currentColor" aria-hidden="true" className="text-warning" /></span>
      <span className="min-w-0">{children}</span>
    </span>
  );
}

const CUT_AFTER = { 1: "line-clamp-1", 2: "line-clamp-2" } as const;

export function CutOnDesktop({ text, lines }: { text: string; lines: keyof typeof CUT_AFTER }) {
  const [cut, setCut] = useState(false);
  return <span ref={(el) => { if (el) setCut(el.scrollHeight > el.clientHeight); }} title={cut ? text : undefined} className={cn(CUT_AFTER[lines], "min-w-0 max-sm:line-clamp-none")}>{text}</span>;
}

export const secondLine = (text: string, warns = false): ReactNode =>
  (warns ? <Warning><CutOnDesktop text={text} lines={1} /></Warning> : <CutOnDesktop text={text} lines={1} />);

type Listed = Extract<VoiceModels, { models: unknown }>;

function rowWith({ models, recommended, picked, dropped, trouble }: Listed, saved: string | undefined): { models: readonly VoiceModel[]; inUse: string; dropped: string | null } {
  if (!saved || saved === recommended) return { models, inUse: recommended, dropped: null };
  const listed = models.some(({ id }) => id === saved);
  const knownGone = trouble ? dropped === true && saved === picked : !listed;
  if (knownGone) return { models: models.filter(({ id }) => id !== saved), inUse: recommended, dropped: saved };
  return { models: listed ? models : [...models, { id: saved, name: saved }], inUse: saved, dropped: null };
}

function optionsOf(models: readonly VoiceModel[], recommended: string): DropdownOption[] {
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

export interface ModelRowParts { subtitle: ReactNode; warning?: string; children: ReactNode }

export function ModelRow({ id, use, title: titleOnThePage, mark, row }: { id: VoiceServiceId; use: SavedModelUse; title?: string; mark?: ReactNode; row?: (parts: ModelRowParts) => ReactNode }) {
  const { value: list, failed, askAgain } = useModels(id, use);
  const { voice, save } = useVoiceSettings();
  const [reading, setReading] = useState(false);
  const words = WORDS[use === "answering" && ONE_MODEL_HEARS_AND_SPEAKS[id] ? "whole" : use];
  const title = titleOnThePage ?? t(words.title);
  const shown = row ?? (({ subtitle, children }: ModelRowParts) => <SettingRow title={title} subtitle={subtitle}>{children}</SettingRow>);
  const readAgain = async () => {
    setReading(true);
    await askAgain();
    setReading(false);
  };
  const tryAgain = <Button size="row" data-voice-models-again="" busy={reading} onClick={() => void readAgain()}>{t("common.tryAgain")}</Button>;
  if (!list && (failed || reading)) return shown({ subtitle: secondLine(t("voice.models.unreadCalls"), true), warning: t("voice.models.unreadCalls"), children: tryAgain });
  if (!list) return shown({ subtitle: secondLine(t(words.hint)), children: null });
  if ("setInAgent" in list) {
    return shown({
      subtitle: secondLine(t(words.hint)),
      children: <span data-voice-model-set-in="" className="text-[13px] leading-[18px] text-ink-secondary">{t("voice.models.setIn", { agent: list.setInAgent.name })}</span>,
    });
  }
  const { models, inUse, dropped } = rowWith(list, voice?.models[id]?.[use]);
  const warning = dropped
    ? t("voice.models.droppedCalls", { model: dropped })
    : list.trouble && t("voice.models.unreadCalls");
  return shown({
    subtitle: warning ? secondLine(warning, true) : secondLine(t(words.hint)),
    ...(warning ? { warning } : {}),
    children: <>
      {list.trouble && tryAgain}
      <Dropdown data-settings-select={`voice-model-${use}`} label={title} value={inUse} options={mark ? optionsOf(models, list.recommended).map((option) => ({ ...option, preview: mark })) : optionsOf(models, list.recommended)} reportsSamePick={dropped !== null}
        className={list.trouble ? "opacity-50" : undefined} onValueChange={(model) => void save({ models: { [id]: { [use]: model === list.recommended ? null : model } } })} />
    </>,
  });
}
