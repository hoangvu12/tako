import { useState, type ReactNode } from "react";

import { BOT_PROFILE_LIMITS } from "../../../../../../../packages/shared/bot-profile";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { soulPatchFor, utf8Bytes } from "@/lib/soul";
import type { Bot } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { BareTextArea } from "@/components/atoms/BareField";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { CardLabel } from "@/components/molecules/RowGroup";
import { SheetPane } from "@/components/molecules/SheetPane";

const unsavedUntilReload = new Map<string, string>();

export function clearInstructionDrafts(): void {
  unsavedUntilReload.clear();
}

export function InstructionsModal({ bot, derived }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  onClose: () => void;
}) {
  const limit = BOT_PROFILE_LIMITS.soul;
  const saved = bot.soul ?? "";
  const [draft, setDraftState] = useState(() => unsavedUntilReload.get(bot.id) ?? saved);
  const [justSaved, setJustSaved] = useState(false);
  const bytes = utf8Bytes(draft);
  const over = bytes > limit;
  const canSave = !over && draft !== saved;
  const prompt = t("botPanel.ui.botSettingsSimpleInstructionsPlaceholder", { name: bot.name });

  const setDraft = (value: string) => {
    if (value === saved) unsavedUntilReload.delete(bot.id);
    else unsavedUntilReload.set(bot.id, value);
    setDraftState(value);
    setJustSaved(false);
  };

  const save = () => {
    const patch = soulPatchFor(draft, limit);
    if (!canSave || !patch) return;
    derived.patch(patch);
    unsavedUntilReload.delete(bot.id);
    setJustSaved(true);
  };

  return (
    <SheetPane data-panel-modal="instructions" title={t("botPanel.ui.botSettingsSimpleInstructions")}>
      <InstructionsCard
        label={prompt}
        value={draft}
        invalid={over}
        placeholder={t("botPanel.instructionsHint", { name: bot.name })}
        onChange={setDraft}
        onSave={save}
        canSave={canSave}
        saved={justSaved && !canSave}
        note={over
          ? <span data-instructions-count aria-live="polite" className="text-danger">{t("botPanel.instructions.tooLong", { count: bytes.toLocaleString(), limit: limit.toLocaleString() })}</span>
          : null}
      />
    </SheetPane>
  );
}

export function InstructionsCard({ label, value, disabled, invalid, placeholder, onChange, onSave, canSave, saved, note, showSave = true, dir }: {
  label: string;
  value: string;
  disabled?: boolean;
  invalid?: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onSave: () => void;
  canSave: boolean;
  saved: boolean;
  note?: ReactNode;
  showSave?: boolean;
  dir?: "auto";
}) {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <CardLabel>{label}</CardLabel>
      <div
        data-instructions-card
        className={cn(
          "flex min-h-[240px] flex-1 flex-col rounded-[12px] border bg-transparent",
          invalid ? "border-danger/60" : "border-ink/10",
        )}
      >
        <BareTextArea
          data-autofocus
          dir={dir}
          value={value}
          disabled={disabled}
          aria-label={label}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          onValueChange={onChange}
          submitsWith="mod+enter"
          onSubmit={onSave}
          className="min-h-0 flex-1 rounded-t-[12px] px-3 pb-2 pt-2.5 text-label disabled:text-ink/68"
        />
        <div className="flex min-h-11 shrink-0 items-center justify-end gap-3 py-1.5 pl-3 pr-1.5">
          {note && <span className="mr-auto text-[12px] leading-4 tabular-nums tracking-[0.01em] text-ink-secondary">{note}</span>}
          {showSave && (
            <Button look="primary" size="row" data-modal-action="save" disabled={!canSave} onClick={onSave}>
              {saved ? t("botPanel.ui.commonSaved") : t("botPanel.ui.commonSave")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
