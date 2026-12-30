import { useState } from "react";

import type { OwnVoice } from "../../../../../../../packages/shared/own-voices";
import { MoreHorizontal, Plus } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { useOwnVoices } from "@/state/server-data/own-voices";
import { IconButton } from "@/components/atoms/IconButton";
import { TextField } from "@/components/atoms/TextField";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { Problem } from "@/components/molecules/Problem";
import { WindowPresence } from "@/components/molecules/Window";
import { useCallVoices } from "../choose/services";
import { SampleMark, useVoiceSample, type HeardVoice } from "../choose/voice-sample";
import { LONGEST_NAME } from "./longest-name";

const listed = (names: readonly string[]): string => new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names);

export function whoSpeaksWith({ usedBy }: OwnVoice): string {
  if (usedBy.length === 0) return t("voice.own.noBot");
  return usedBy.length === 1 ? t("voice.own.oneBot", { bot: usedBy[0]!.name }) : t("voice.own.someBots", { bots: listed(usedBy.map(({ name }) => name)) });
}

export function DashedPlus({ small = false }: { small?: boolean }) {
  return <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-lg border border-dashed border-ink/25 text-ink-secondary", small ? "size-7 drawer:size-9" : "size-[30px]")}><Plus size={small ? 14 : 16} /></span>;
}

export function HearOwnVoice({ voice, size = "row" }: { voice: HeardVoice; size?: "row" | "card" }) {
  const { phaseOf, press } = useVoiceSample(), phase = phaseOf(voice);
  return (
    <IconButton size={size} look={phase === "playing" ? "primary" : "filled"} label={t(phase === "failed" ? "voice.sampleFailed" : "voice.settings.hear", { voice: voice.name })} pressed={phase === "playing"} busy={phase === "waiting"} onClick={() => press(voice)}>
      <SampleMark phase={phase} />
    </IconButton>
  );
}

function RenameVoice({ voice, onClose }: { voice: OwnVoice; onClose(): void }) {
  const { rename } = useOwnVoices();
  const [name, setName] = useState(voice.name), [isBusy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await rename(voice.id, name.trim());
      onClose();
    } catch (cause) {
      setError(friendlyError(cause));
      setBusy(false);
    }
  };
  return (
    <FormDialog title={t("voice.own.renameTitle")} canSave={Boolean(name.trim())} busy={isBusy} error={error} onSave={save} onClose={onClose} data-voice-own="rename">
      <FormField label={t("voice.presets.name")}><TextField value={name} onValueChange={setName} maxLength={LONGEST_NAME} autoFocus /></FormField>
    </FormDialog>
  );
}

function useWhoSpeaksThen(voice: OwnVoice): string | null {
  const { bots } = useStore().state, read = useCallVoices()?.read;
  if (voice.usedBy.length === 0) return null;
  const inUse = typeof read === "object" ? read : null, names = listed(voice.usedBy.map(({ name }) => name));
  const then = new Set(voice.usedBy.map(({ botId }) => {
    const saved = inUse && bots.find(({ id }) => id === botId)?.voices?.[inUse.list];
    return (inUse?.voices.find(({ id }) => id === saved) ?? inUse?.voices.find(({ id }) => id === inUse.usual) ?? inUse?.voices[0])?.name;
  }));
  const [only] = then, one = voice.usedBy.length === 1;
  if (then.size === 1 && only) return t(one ? "voice.own.botThen" : "voice.own.botsThen", { bots: names, voice: only });
  return t(one ? "voice.own.botThenOther" : "voice.own.botsThenOther", { bots: names });
}

function DeleteVoice({ voice, isOpen, onClose }: { voice: OwnVoice; isOpen: boolean; onClose(): void }) {
  const { remove } = useOwnVoices(), then = useWhoSpeaksThen(voice);
  const [isBusy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await remove(voice.id);
      onClose();
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  const says = [voice.recording && t("voice.own.recordingGoesToo"), then].filter(Boolean).join(" ");
  return <ConfirmDialog open={isOpen} title={t("voice.own.deleteTitle", { voice: voice.name })} body={error ? <Problem at="sentence">{error}</Problem> : says || t("voice.own.noBot")} confirmLabel={t("voice.own.delete")} pending={isBusy} onCancel={onClose} onConfirm={() => void confirm()} />;
}

export function OwnVoiceMenu({ voice, size = "row" }: { voice: OwnVoice; size?: "row" | "card" }) {
  const [opened, setOpened] = useState<"rename" | "delete" | null>(null), label = t("voice.own.more", { voice: voice.name });
  return (
    <>
      <Menu label={label} rows={[{ key: "rename", label: t("voice.presets.rename"), onSelect: () => setOpened("rename") }, { key: "delete", label: t("common.delete"), onSelect: () => setOpened("delete") }]}>
        <MenuTrigger render={<IconButton size={size} look="quiet" label={label} data-voice-own-more={voice.id}><MoreHorizontal size={15} /></IconButton>} />
      </Menu>
      <WindowPresence>{opened === "rename" && <RenameVoice key="rename" voice={voice} onClose={() => setOpened(null)} />}</WindowPresence>
      <DeleteVoice voice={voice} isOpen={opened === "delete"} onClose={() => setOpened(null)} />
    </>
  );
}
