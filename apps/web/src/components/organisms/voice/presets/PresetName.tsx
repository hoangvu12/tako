import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Badge } from "@/components/atoms/Badge";
import { BareField } from "@/components/atoms/BareField";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { rowCls } from "@/components/molecules/ListRows";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";
import { Warning } from "@/components/organisms/voice/choose/ModelRow";

export function PresetName({ name, startsFocused, onRename }: { name: string; startsFocused: boolean; onRename(name: string): Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const open = draft !== null;
  useEffect(() => {
    if (wasOpen.current && !open) renameButton.current?.focus();
    wasOpen.current = open;
  }, [open]);
  if (draft === null) {
    return (
      <SettingRow title={t("voice.presets.name")} subtitle={name}>
        <Button ref={renameButton} size="row" autoFocus={startsFocused} data-voice-preset-rename="" onClick={() => { setProblem(null); setDraft(name); }}>{t("voice.presets.rename")}</Button>
      </SettingRow>
    );
  }
  const typed = draft.trim();
  const save = async () => {
    if (typed === name) return setDraft(null);
    setSaving(true);
    setProblem(null);
    try {
      await onRename(typed);
      setDraft(null);
    } catch (cause) {
      setProblem(friendlyError(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form data-voice-preset-name="" className={cn(rowCls, "min-h-[52px] flex-wrap")} onSubmit={(event) => { event.preventDefault(); if (typed) void save(); }}>
      <TextField aria-label={t("voice.presets.nameField")} autoFocus autoComplete="off" spellCheck={false} value={draft} disabled={saving}
        onFocus={(event) => event.target.select()} onValueChange={setDraft}
        onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setDraft(null); } }} className="min-w-0 flex-1" />
      <Button type="submit" look="primary" disabled={!typed} busy={saving}>{t("common.save")}</Button>
      <Button disabled={saving} onClick={() => setDraft(null)}>{t("common.cancel")}</Button>
      {problem && <p className="m-0 basis-full text-[13px] leading-[18px]"><Warning>{problem}</Warning></p>}
    </form>
  );
}

export function UnsavedName({ name, isNew = false, saving, onName, className }: { name: string; isNew?: boolean; saving: boolean; onName(name: string): void; className?: string }) {
  return (
    <>
      <BareField aria-label={t("voice.presets.nameField")} autoFocus autoComplete="off" spellCheck={false} value={name} disabled={saving} maxLength={200}
        onFocus={(event) => { if (isNew) event.target.select(); }} onValueChange={onName} size={Math.min(Math.max(name.length, 8), 40)}
        className={cn("h-8 max-w-full shrink rounded-field bg-field px-[9px] font-medium disabled:opacity-50", className)} />
      <Badge tone="warning">{t("voice.presets.notSaved")}</Badge>
    </>
  );
}

export function SaveOrDiscard({ named, saving, onDiscard }: { named: boolean; saving: boolean; onDiscard(): void }) {
  return (
    <>
      <Button type="submit" look="primary" size="row" data-voice-draft-save="" disabled={!named} busy={saving}>{t("common.save")}</Button>
      <Button size="row" data-voice-draft-discard="" disabled={saving} onClick={onDiscard}>{t("voice.presets.discard")}</Button>
    </>
  );
}

export function UnsavedHead({ mark, name, line, isNew, triesToLeave, saving, problem, onName, onSave, onDiscard }: {
  mark: ReactNode;
  name: string;
  line: string;
  isNew: boolean;
  triesToLeave: number;
  saving: boolean;
  problem: string | null;
  onName(name: string): void;
  onSave(): void;
  onDiscard(): void;
}) {
  const head = useRef<HTMLFormElement>(null);
  const triedToLeave = triesToLeave > 0;
  useEffect(() => { if (triesToLeave > 0) head.current?.scrollIntoView({ block: "nearest" }); }, [triesToLeave]);
  const named = name.trim() !== "";
  return (
    <form ref={head} data-voice-unsaved="" data-voice-leaving-held={triedToLeave ? "" : undefined} onSubmit={(event) => { event.preventDefault(); if (named && !saving) onSave(); }}
      className={cn("-my-3 flex flex-wrap items-center max-sm:my-0 gap-x-3.5 gap-y-2 rounded-2xl border px-3 py-3 [transition:background-color_150ms_ease,border-color_150ms_ease] motion-reduce:transition-none",
        triedToLeave ? "border-warning/60 bg-warning/[0.08]" : "border-transparent")}>
      {mark}
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex min-w-0 items-center gap-2 max-sm:flex-wrap">
          <UnsavedName name={name} isNew={isNew} saving={saving} onName={onName} className="-ms-[9px] text-body phone-typing:text-title max-sm:ms-0 max-sm:min-w-full" />
        </div>
        <p className="m-0 mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{line}</p>
      </div>
      <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
        <span className="relative text-[13px] leading-[18px]">
          <span aria-hidden="true" className="invisible flex items-start gap-1.5"><span className="w-[13px] shrink-0" />{t("voice.presets.saveOrDiscard")}</span>
          {triedToLeave && <span key={triesToLeave} data-voice-save-first="" className="absolute inset-0"><Warning>{t("voice.presets.saveOrDiscard")}</Warning></span>}
        </span>
        <SaveOrDiscard named={named} saving={saving} onDiscard={onDiscard} />
      </div>
      {problem && <p className="m-0 basis-full text-[13px] leading-[18px]"><Warning>{problem}</Warning></p>}
    </form>
  );
}
