import { useRef, useState } from "react";

import { VOICE_LANGUAGES } from "../../../../../../../packages/shared/voice-chat";
import { LONGEST_WORD_TO_KNOW, MOST_WORDS_TO_KNOW, type PauseStep, type VoiceServiceStatus } from "../../../../../../../packages/shared/voice-services";
import { X } from "@/icons";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { secondLine } from "./ModelRow";
import { serviceName, useVoiceSettings, type CallChoice, type ServiceId } from "./services";

const PAUSES = [["eager", "voice.every.pause.short"], ["normal", "voice.every.pause.normal"], ["patient", "voice.every.pause.long"]] as const satisfies ReadonlyArray<readonly [PauseStep, string]>;

type Limit = "full" | "long";

function wordsWith(words: readonly string[], typed: string, finished: boolean): { words: readonly string[]; left: string; limit: Limit | null } {
  const parts = typed.split(",");
  const waiting = finished ? "" : parts.pop()!;
  const next = [...words];
  const limitOn = (word: string): Limit | null => (word.length > LONGEST_WORD_TO_KNOW ? "long" : next.length >= MOST_WORDS_TO_KNOW ? "full" : null);
  for (const [at, part] of parts.entries()) {
    const word = part.trim();
    if (!word || next.includes(word)) continue;
    const limit = limitOn(word);
    if (limit) return { words: next, left: [...parts.slice(at), waiting].filter((rest) => rest.trim()).join(","), limit };
    next.push(word);
  }
  return { words: next, left: waiting, limit: waiting.trim() ? limitOn(waiting.trim()) : null };
}

function WordsRow({ words, note, onSave }: { words: readonly string[]; note: string; onSave: (words: readonly string[]) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [beingSaved, setBeingSaved] = useState<readonly string[] | null>(null);
  const saves = useRef(0);
  const [typed, setTyped] = useState("");
  const [limit, setLimit] = useState<Limit | null>(null);
  const shown = beingSaved ?? words;
  const title = t("voice.every.words");
  const keep = (next: readonly string[]) => {
    const mine = ++saves.current;
    setBeingSaved(next);
    void onSave(next).finally(() => { if (mine === saves.current) setBeingSaved(null); });
  };
  const take = (text: string, finished: boolean): boolean => {
    const next = wordsWith(shown, text, finished);
    setTyped(next.left);
    setLimit(next.limit);
    if (next.words.length !== shown.length) keep(next.words);
    return next.limit === null;
  };
  const remove = (word: string) => {
    setLimit(null);
    keep(shown.filter((one) => one !== word));
  };
  const hint = !open ? secondLine(note)
    : limit === "full" ? secondLine(t("voice.every.words.full", { count: MOST_WORDS_TO_KNOW }), true)
      : limit === "long" ? secondLine(t("voice.every.words.long", { count: LONGEST_WORD_TO_KNOW }), true)
        : secondLine(t("voice.every.words.how"));
  return (
    <SettingRow title={title} subtitle={hint} message={open && (
      <div data-voice-words-box="" className="flex min-h-[68px] cursor-text flex-wrap content-start gap-1.5 rounded-[10px] bg-app p-1.5 text-[13px] leading-[18px] tracking-[0.015em] shadow-[inset_0_0_0_1px_var(--color-edge)] focus-within:shadow-[inset_0_0_0_1.5px_var(--color-focus)]"
        onClick={(event) => event.currentTarget.querySelector("input")?.focus()}>
        {shown.map((word) => (
          <span key={word} data-voice-word={word} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full bg-ink/8 ps-2.5 pe-1 text-ink">
            <span className="truncate">{word}</span>
            <button type="button" aria-label={t("voice.every.words.remove", { word })} onClick={() => remove(word)}
              className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-tertiary outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
              <X size={10} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input autoFocus aria-label={title} value={typed} autoComplete="off" autoCapitalize="off" spellCheck={false}
          onChange={(event) => take(event.target.value, false)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); take(typed, true); } }}
          className="h-6 min-w-[96px] flex-1 bg-transparent px-1 text-ink outline-none" />
      </div>
    )}>
      {shown.length > 0 && <span data-voice-words-count="" className="text-[13px] leading-[18px] tabular-nums text-ink-secondary">{t(shown.length === 1 ? "voice.every.words.one" : "voice.every.words.count", { count: shown.length })}</span>}
      <button type="button" data-voice-words-edit="" aria-expanded={open} className="ui-button ui-button-pill shrink-0"
        onClick={() => { if (!open) setOpen(true); else if (take(typed, true)) setOpen(false); }}>
        <SteadyLabel words={[t("voice.every.words.edit"), t("voice.every.words.add"), t("common.done")]}>
          {open ? t("common.done") : shown.length ? t("voice.every.words.edit") : t("voice.every.words.add")}
        </SteadyLabel>
      </button>
    </SettingRow>
  );
}

export function ForEveryService({ services, callsUse }: { services: readonly VoiceServiceStatus[]; callsUse: CallChoice | null }) {
  const { voice, save } = useVoiceSettings();
  const words = voice?.words ?? [];
  const dictationUses = voice?.dictationThrough ?? null;
  const actsWith = (id: ServiceId | null) => services.find((service) => service.id === id)?.acts;
  const calls = actsWith(callsUse), dictation = actsWith(dictationUses);
  const noEffectOnCalls = (acts: boolean | undefined) => (callsUse && acts === false
    ? callsUse === "local" ? t("voice.every.noEffect.localCalls") : t("voice.every.noEffect.calls", { service: serviceName(callsUse) }) : null);
  const noEffectOnDictation = dictationUses && dictation?.wordsInDictation === false
    ? dictationUses === "local" ? t("voice.every.noEffect.localDictation") : t("voice.every.noEffect.dictation", { service: serviceName(dictationUses) }) : null;
  const wordsInCalls = noEffectOnCalls(calls?.wordsInCalls);
  const withItsNote = (hint: string, note: string | null) => (note ? `${hint} ${note}` : hint);
  const languages = [{ value: "auto", label: t("voice.use.automatic") }, ...VOICE_LANGUAGES.filter(([code]) => code !== "auto").map(([code, name]) => ({ value: code as string, label: name as string }))];
  return (
    <SettingsGroup label={t("voice.every.title")} block="voice-every">
      <SettingsRows>
        <SettingRow title={t("settings.voice.language")} subtitle={secondLine(t("settings.voice.languageHint"))}>
          <SettingsSelect data-settings-select="voice-language" aria-label={t("settings.voice.language")} value={voice?.language ?? "auto"}
            options={languages} onChange={(event) => void save({ language: event.target.value })} />
        </SettingRow>
        <SettingRow title={t("voice.every.pause")} subtitle={secondLine(withItsNote(t("voice.every.pauseHint"), noEffectOnCalls(calls?.pause)))}>
          <SettingsSelect data-settings-select="voice-pause" aria-label={t("voice.every.pause")} value={voice?.pause ?? "normal"}
            options={PAUSES.map(([value, label]) => ({ value, label: t(label) }))} onChange={(event) => void save({ pause: event.target.value as PauseStep })} />
        </SettingRow>
        <WordsRow words={words} note={withItsNote(t("voice.every.wordsHint"), wordsInCalls && noEffectOnDictation ? t("voice.every.noEffect.both") : wordsInCalls ?? noEffectOnDictation)} onSave={(next) => save({ words: next })} />
      </SettingsRows>
    </SettingsGroup>
  );
}
