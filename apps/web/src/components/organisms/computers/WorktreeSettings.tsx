import { useState } from "react";

import { SavedField } from "@/components/molecules/SavedFields";
import { RadioGroup } from "@/components/atoms/Radio";
import { Switch } from "@/components/atoms/Switch";
import { ChoiceRow, SelectRow, SwitchRow } from "@/components/molecules/ControlRows";
import { FoldRow } from "@/components/molecules/Fold";
import { ItemRow, NavRow } from "@/components/molecules/Row";
import { Card, CardLabel } from "@/components/molecules/RowGroup";
import { FolderPages } from "@/components/organisms/projects/FolderPages";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useWorktreeSettings } from "@/state/server-data/worktrees";
import { CLEARING_DAYS, clears, KEEP_WITH, type ClearingRules, type WorktreeSettings } from "../../../../../../packages/shared/worktree-clearing";

export type WorktreePage = "folder" | "clear";

export function WorktreesGroup({ onOpen }: { onOpen: (page: WorktreePage, title: string) => void }) {
  const { saved } = useWorktreeSettings();
  if (!saved) return null;
  return (
    <Card label={t("settings.worktrees.title")} hint={t("settings.worktrees.hint")} data-settings-block="worktrees">
      <NavRow title={t("settings.worktrees.folder")} value={saved.folder ?? t("settings.worktrees.own")} onClick={() => onOpen("folder", t("settings.worktrees.folderTitle"))} />
      <NavRow title={t("settings.worktrees.clear")} value={t(clears(saved) ? "botPanel.sheet.on" : "botPanel.sheet.off")} onClick={() => onOpen("clear", t("settings.worktrees.clear"))} />
    </Card>
  );
}

export function WorktreesPage({ page, onOtherFolder }: { page: WorktreePage; onOtherFolder: () => void }) {
  const { saved, save, error } = useWorktreeSettings();
  if (!saved) return null;
  if (page === "folder") return <FolderChoice folder={saved.folder} error={error} onOwn={() => void save({ folder: null })} onOther={onOtherFolder} />;
  return <ClearingRulesRows rules={saved} error={error} onChange={(change) => void save(change)} />;
}

function FolderChoice({ folder, error, onOwn, onOther }: { folder: WorktreeSettings["folder"]; error: string; onOwn: () => void; onOther: () => void }) {
  return (
    <RadioGroup label={t("settings.worktrees.folderTitle")} chooses="on-press" value={folder === null ? "own" : "other"} onValueChange={(choice) => { if (choice === "own") onOwn(); }}>
      <Card footnote={t("settings.worktrees.folderNote")} error={error} data-settings-block="worktree-folder">
        <ChoiceRow value="own" title={t("settings.worktrees.own")} hint={t("settings.worktrees.ownHint")} />
        <ChoiceRow value="other" title={t("settings.worktrees.other")} hint={folder ?? t("settings.worktrees.otherHint")} onClick={onOther} />
      </Card>
    </RadioGroup>
  );
}

export function WorktreeFolderPages() {
  const { saveOrThrow } = useWorktreeSettings();
  return <FolderPages choose={({ path }) => saveOrThrow({ folder: path })} />;
}

export function ClearingRulesRows({ rules, error, onChange }: { rules: ClearingRules; error: string; onChange: (change: Partial<ClearingRules>) => void }) {
  return (
    <>
      <CardLabel hint={t("settings.worktrees.clearNote")} />
      <Card label={t("settings.worktrees.when")} error={error} data-settings-block="worktree-clearing">
        <SwitchRow title={t("settings.worktrees.deleted")} checked={rules.deleted} onChange={(deleted) => onChange({ deleted })} />
        <SwitchRow title={t("settings.worktrees.merged")} checked={rules.merged} onChange={(merged) => onChange({ merged })} />
        <DaysRow title={t("settings.worktrees.quiet")} days={rules.quietDays} onChange={(quietDays) => onChange({ quietDays })} />
        <FoldRow title={t("settings.docs.advanced")}>
          <DaysRow title={t("settings.worktrees.archived")} days={rules.archivedDays} onChange={(archivedDays) => onChange({ archivedDays })} />
          <SwitchRow title={t("settings.worktrees.unchanged")} hint={t("settings.worktrees.unchangedHint")} checked={rules.unchanged} onChange={(unchanged) => onChange({ unchanged })} />
          <SelectRow wholeValue title={t("settings.worktrees.keep")} value={rules.keepWith} options={KEEP_WITH.map((value) => ({ value, label: t(`settings.worktrees.keep.${value}`) }))} onChange={(keepWith) => onChange({ keepWith })} />
        </FoldRow>
      </Card>
    </>
  );
}

function DaysRow({ title, days, onChange }: { title: string; days: number | null; onChange: (days: number | null) => void }) {
  const [refused, setRefused] = useState(0), [last, setLast] = useState<number>(CLEARING_DAYS.start);
  const isOn = days !== null, shown = days ?? last;
  const save = (typed: string) => {
    const next = Number(typed);
    if (Number.isInteger(next) && next >= CLEARING_DAYS.min && next <= CLEARING_DAYS.max) onChange(next);
    else setRefused(refused + 1);
  };
  return (
    <ItemRow title={title}>
      <SavedField key={refused} inputMode="numeric" aria-label={`${title} (${t("settings.worktrees.days")})`} value={String(shown)} disabled={!isOn} onSave={save} className="w-10 text-center" />
      <span className={cn(!isOn && "opacity-45")}>{t("settings.worktrees.days")}</span>
      <Switch aria-label={title} checked={isOn} onCheckedChange={(on) => { setLast(shown); onChange(on ? shown : null); }} />
    </ItemRow>
  );
}
