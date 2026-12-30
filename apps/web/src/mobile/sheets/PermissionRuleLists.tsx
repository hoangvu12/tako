import { useEffect, useState, type ReactNode } from "react";

import { TextField } from "@/components/atoms/TextField";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { useRuleEditing, type RuleEditing } from "@/components/organisms/permissions/PermissionRuleLists";
import { WishLimit } from "@/components/organisms/permissions/WishLimit";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ruleToEdit } from "@/lib/permission-card";
import { wishIn } from "@/lib/permission-settings";
import { listIsFull, RULE_MAX_CHARS, type RuleList } from "../../../../../packages/shared/permission-rules";
import { Check, Pause, Plus, Trash2, X } from "../../icons";
import { haptic } from "../haptics";
import { rowCls, RowIcon, RowMark, rowTitleCls } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { Problem } from "@/components/molecules/Problem";

function RuleField({ start, saving, onSave, onCancel }: { start: string; saving: boolean; onSave: (rule: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(start);
  const ready = text.trim().length > 0 && !saving;
  return (
    <form data-permission-rule-field="" className={cn(rowCls, "gap-1 py-1.5")} onSubmit={(event) => { event.preventDefault(); if (ready) onSave(text); }}>
      <TextField
        autoFocus
        value={text}
        maxLength={RULE_MAX_CHARS}
        enterKeyHint="done"
        autoComplete="off"
        aria-label={t("permRules.placeholder")}
        placeholder={t("permRules.placeholder")}
        onValueChange={setText}
        className="min-w-0 flex-1"
      />
      <IconButton label={t("permRules.save")} type="submit" disabled={!ready}><Check aria-hidden size={20} /></IconButton>
      <IconButton label={t("approval.action.cancel")} onClick={onCancel}><X aria-hidden size={20} /></IconButton>
    </form>
  );
}

type Open = { adding: true } | { rule: string } | null;

function RuleListCard({ list, title, heading, mark, editing, startWith }: { list: RuleList; title: string; heading?: string; mark: ReactNode; editing: RuleEditing; startWith?: string }) {
  const rules = editing.rules[list];
  const [open, setOpen] = useState<Open>(startWith && rules.includes(startWith) ? { rule: startWith } : null);
  const full = listIsFull(rules);
  const close = () => setOpen(null);
  const closeIfSaved = (saved: boolean) => { if (saved) close(); };
  return (
    <Card label={heading} footnote={full && t("permRules.full")}>
      <div data-permission-rules={list} className={rowCls}>
        <RowMark>{mark}</RowMark>
        <h3 className={rowTitleCls}>{title}</h3>
      </div>
      {rules.map((rule) => open && "rule" in open && open.rule === rule
        ? <RuleField key={rule} start={rule} saving={editing.saving} onCancel={close} onSave={(to) => void editing.change(list, rule, to).then(closeIfSaved)} />
        : (
          <div key={rule} data-permission-rule="" className={cn(rowCls, "flex-wrap gap-x-1 gap-y-0 py-1")}>
            <Pressable aria-label={`${t("permCard.editRule")}: ${wishIn(rule).short}`} disabled={editing.saving} onClick={() => { haptic("pick"); setOpen({ rule }); }} className={cn(rowTitleCls, "min-w-0 flex-1 py-2 text-left text-ink-secondary [--row-title-weight:var(--font-weight-normal)]")}>{wishIn(rule).short}</Pressable>
            <IconButton label={`${t("permRules.remove")}: ${wishIn(rule).short}`} disabled={editing.saving} onClick={() => { haptic("pick"); void editing.remove(list, rule); }}><Trash2 aria-hidden size={18} /></IconButton>
            <WishLimit limit={wishIn(rule).limit} />
          </div>
        ))}
      {open && "adding" in open && <RuleField start="" saving={editing.saving} onCancel={close} onSave={(rule) => void editing.add(list, rule).then(closeIfSaved)} />}
      <Pressable look="row" data-permission-add-rule="" disabled={full || editing.saving} onClick={() => { haptic("pick"); setOpen({ adding: true }); }} className={rowCls}>
        <RowIcon icon={Plus} />
        <span className={rowTitleCls}>{t("permissionMode.rules.add")}</span>
      </Pressable>
    </Card>
  );
}

export function PhoneRuleLists({ resting = false }: { resting?: boolean }) {
  const editing = useRuleEditing();
  const [asked] = useState(() => ruleToEdit(false));
  useEffect(() => { ruleToEdit(true); }, []);
  return (
    <div className={cn("flex flex-col gap-3", resting && "opacity-50")}>
      <RuleListCard list="askFirst" heading={t("permissionMode.rules")} title={t("permissionMode.rules.askFirst")} editing={editing}
        mark={<span className="flex size-5 items-center justify-center rounded-full bg-warning text-menu"><Pause size={11} fill="currentColor" /></span>} />
      <RuleListCard list="neverAsk" title={t("permissionMode.rules.neverAsk")} editing={editing} startWith={asked?.rule}
        mark={<span className="flex size-5 items-center justify-center rounded-full bg-success text-menu"><Check size={12} /></span>} />
      <p className="px-4 text-body text-ink-secondary">{t("permRules.covers")}</p>
      <Problem>{editing.failed}</Problem>
    </div>
  );
}
