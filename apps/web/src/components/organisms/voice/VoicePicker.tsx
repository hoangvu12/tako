import { useState } from "react";

import { Dropdown, type DropdownOption } from "@/components/molecules/Dropdown";
import { t } from "@/lib/i18n";

export interface PickerVoice {
  id: string;
  label: string;
  description?: string;
  publicOwnerId?: string;
}

const DEFAULT = "default";
const SKELETON_ROWS = ["first", "second", "third", "fourth"];

function VoiceSkeleton() {
  return (
    <span role="status" aria-label={t("voice.loading")} className="block text-start">
      {SKELETON_ROWS.map((row) => (
        <span key={row} data-voice-skeleton="" className="block animate-pulse py-2">
          <span className="block h-3.5 w-2/5 rounded bg-raised" />
          <span className="mt-1.5 block h-3 w-4/5 rounded bg-raised/70" />
        </span>
      ))}
    </span>
  );
}

const NoVoiceMatches = () => (
  <>
    {t("voice.noMatches")}
    <span className="mt-0.5 block text-small text-ink-secondary">{t("voice.noMatchesHint")}</span>
  </>
);

function voiceOptions(voices: readonly PickerVoice[], defaultLabel: string, { searching, loading }: { searching: boolean; loading: boolean }): DropdownOption[] {
  const own = voices.filter((voice) => !voice.publicOwnerId);
  const library = voices.filter((voice) => voice.publicOwnerId);
  const option = (voice: PickerVoice): DropdownOption => ({ value: voice.id, label: voice.label, hint: voice.description, title: voice.description, disabled: loading });
  return [
    ...(searching ? [] : [{ value: DEFAULT, label: defaultLabel, disabled: loading }]),
    ...own.map((voice, at) => ({ ...option(voice), ...(at === 0 && library.length > 0 && { startsGroup: { label: t("voice.yourVoices") } }) })),
    ...library.map((voice, at) => ({ ...option(voice), ...(at === 0 && { startsGroup: { label: t("voice.library"), hint: t("voice.libraryHint") } }) })),
  ];
}

export function VoicePicker({ value, voices, loading, query, onQuery, onPick, defaultLabel, ariaLabel, pending }: {
  value: string;
  voices: PickerVoice[];
  loading: boolean;
  query: string;
  onQuery: (query: string) => void;
  onPick: (voice: PickerVoice) => void;
  defaultLabel: string;
  ariaLabel: string;
  pending?: PickerVoice;
}) {
  const [lastSelected, setLastSelected] = useState<PickerVoice>();
  const listed = voices.find((voice) => voice.id === value);
  if (listed && listed !== lastSelected) setLastSelected(listed);
  const known = lastSelected?.id === value ? lastSelected.label : undefined;
  const searching = query.trim() !== "";
  const firstLoad = loading && voices.length === 0;

  return (
    <Dropdown
      data-voice-picker=""
      label={ariaLabel}
      value={value || DEFAULT}
      options={firstLoad ? [] : voiceOptions(voices, defaultLabel, { searching, loading })}
      unlistedLabel={known ?? (loading ? t("voice.loading") : value ? t("voice.current") : defaultLabel)}
      waitingFor={pending && `${pending.label}: ${t("voice.adding")}`}
      search={{ query, onQuery, label: t("voice.search"), loading, empty: firstLoad ? <VoiceSkeleton /> : <NoVoiceMatches /> }}
      onValueChange={(id) => onPick(voices.find((voice) => voice.id === id) ?? { id: "", label: defaultLabel })}
      listClassName="[&_[data-select-hint]]:truncate [&_[data-select-hint]]:text-small"
    />
  );
}
