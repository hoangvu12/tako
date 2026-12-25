import { useState } from "react";

import { BOT_PROFILE_LIMITS } from "../../../../../../packages/shared/bot-profile";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { soulPatchFor, utf8Bytes } from "@/lib/soul";
import type { Bot } from "@/state/store";
import type { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { CardLabel, pillPrimaryCls, SheetPane } from "../../ListRows";

const drafts = new Map<string, string>();

export function clearInstructionDrafts(): void {
  drafts.clear();
}

export function InstructionsModal({ bot, derived }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
}) {
  const limit = BOT_PROFILE_LIMITS.soul;
  const saved = bot.soul ?? "";
  const [draft, setDraftState] = useState(() => drafts.get(bot.id) ?? saved);
  const [justSaved, setJustSaved] = useState(false);
  const bytes = utf8Bytes(draft);
  const over = bytes > limit;
  const canSave = !over && draft !== saved;
  const prompt = t("botPanel.ui.botSettingsSimpleInstructionsPlaceholder", { name: bot.name });

  const setDraft = (value: string) => {
    if (value === saved) drafts.delete(bot.id);
    else drafts.set(bot.id, value);
    setDraftState(value);
    setJustSaved(false);
  };

  const save = () => {
    const patch = soulPatchFor(draft, limit);
    if (!canSave || !patch) return;
    derived.patch(patch);
    drafts.delete(bot.id);
    setJustSaved(true);
  };

  return (
    <SheetPane data-panel-modal="instructions" title={t("botPanel.ui.botSettingsSimpleInstructions")}>
      <section className="flex min-h-0 flex-1 flex-col">
        <CardLabel>{prompt}</CardLabel>
        <div
          data-instructions-card
          className={cn(
            "flex min-h-[240px] flex-1 flex-col rounded-[12px] border bg-transparent",
            over ? "border-danger/60" : "border-ink/10",
          )}
        >
          <textarea
            data-autofocus
            value={draft}
            aria-label={prompt}
            aria-invalid={over || undefined}
            placeholder={t("botPanel.instructionsHint", { name: bot.name })}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                event.preventDefault();
                save();
              }
            }}
            className="block min-h-0 w-full flex-1 resize-none rounded-t-[12px] bg-transparent px-3 pb-2 pt-2.5 text-[13px] leading-[18px] tracking-[0.015em] text-ink outline-none placeholder:text-ink/40"
          />
          <div className="flex min-h-11 shrink-0 items-center justify-end gap-3 py-1.5 pl-3 pr-1.5">
            {over && (
              <span className="mr-auto text-[12px] leading-4 tabular-nums tracking-[0.01em] text-ink-secondary">
                <span data-instructions-count aria-live="polite" className="text-danger">{t("botPanel.instructions.tooLong", { count: bytes.toLocaleString(), limit: limit.toLocaleString() })}</span>
              </span>
            )}
            <button type="button" data-modal-action="save" disabled={!canSave} onClick={save} className={pillPrimaryCls}>
              {justSaved && !canSave ? t("botPanel.ui.commonSaved") : t("botPanel.ui.commonSave")}
            </button>
          </div>
        </div>
      </section>
    </SheetPane>
  );
}
