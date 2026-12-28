import { useEffect, useState, type ReactNode } from "react";

import { useRuleEditing, type RuleEditing } from "@/components/organisms/permissions/PermissionRuleLists";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ruleToEdit } from "@/lib/permission-card";
import { listIsFull, RULE_MAX_CHARS, type RuleList } from "../../../../../packages/shared/permission-rules";
import { Check, Pause, Plus, Trash2, X } from "../../icons";
import { haptic } from "../haptics";
import { SettingsSection } from "./SettingsRow";

const rowCls = "flex min-h-[52px] w-full items-center gap-4 px-4 py-3 text-left text-[16px] leading-[22px] text-ink";
const iconButtonCls = "flex size-11 shrink-0 items-center justify-center rounded-full text-ink-secondary disabled:opacity-50";

function RuleField({ start, saving, onSave, onCancel }: { start: string; saving: boolean; onSave: (rule: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(start);
  const ready = text.trim().length > 0 && !saving;
  return (
    <form data-permission-rule-field="" className={cn(rowCls, "gap-1 py-1.5")} onSubmit={(event) => { event.preventDefault(); if (ready) onSave(text); }}>
      <input
        autoFocus
        value={text}
        maxLength={RULE_MAX_CHARS}
        enterKeyHint="done"
        autoComplete="off"
        aria-label={t("permRules.placeholder")}
        placeholder={t("permRules.placeholder")}
        onChange={(event) => setText(event.target.value)}
        className="h-11 min-w-0 flex-1 rounded-[12px] border border-ink/30 bg-transparent px-3 text-[16px] text-ink outline-none placeholder:text-ink-secondary"
      />
      <button type="submit" aria-label={t("permRules.save")} disabled={!ready} className={iconButtonCls}><Check aria-hidden size={20} /></button>
      <button type="button" aria-label={t("approval.action.cancel")} onClick={onCancel} className={iconButtonCls}><X aria-hidden size={20} /></button>
    </form>
  );
}

type Open = { adding: true } | { rule: string } | null;

function RuleListCard({ list, title, heading, mark, editing, startWith }: { list: RuleList; title: string; heading?: string; mark: ReactNode; editing: RuleEditing; startWith?: string }) {
  const rules = editing.rules[list];
  const [open, setOpen] = useState<Open>(startWith && rules.includes(startWith) ? { rule: startWith } : null);
  const full = listIsFull(rules);
  const close = () => setOpen(null);
  return (
    <SettingsSection card title={heading} hint={full ? t("permRules.full") : undefined}>
      <div data-permission-rules={list} className={rowCls}>
        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center">{mark}</span>
        <h3 className="font-medium">{title}</h3>
      </div>
      {rules.map((rule) => open && "rule" in open && open.rule === rule
        ? <RuleField key={rule} start={rule} saving={editing.saving} onCancel={close} onSave={(to) => void editing.change(list, rule, to).then(close)} />
        : (
          <div key={rule} data-permission-rule="" className={cn(rowCls, "gap-1 py-1")}>
            <button type="button" aria-label={`${t("permCard.editRule")}: ${rule}`} onClick={() => { haptic("pick"); setOpen({ rule }); }} className="min-w-0 flex-1 py-2 text-left wrap-break-word text-ink-secondary">{rule}</button>
            <button type="button" aria-label={`${t("permRules.remove")}: ${rule}`} disabled={editing.saving} onClick={() => { haptic("pick"); void editing.remove(list, rule); }} className={iconButtonCls}><Trash2 aria-hidden size={18} /></button>
          </div>
        ))}
      {open && "adding" in open && <RuleField start="" saving={editing.saving} onCancel={close} onSave={(rule) => void editing.add(list, rule).then(close)} />}
      <button type="button" data-permission-add-rule="" disabled={full} onClick={() => { haptic("pick"); setOpen({ adding: true }); }} className={cn(rowCls, "font-medium disabled:opacity-50")}>
        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center text-ink-secondary"><Plus size={18} /></span>
        {t("permissionMode.rules.add")}
      </button>
    </SettingsSection>
  );
}

export function PhoneRuleLists({ resting = false }: { resting?: boolean }) {
  const editing = useRuleEditing();
  const [asked] = useState(() => ruleToEdit(false));
  useEffect(() => { ruleToEdit(true); }, []);
  return (
    <div className={cn("flex flex-col gap-3 [&>section]:mt-0", resting && "opacity-50")}>
      <RuleListCard list="askFirst" heading={t("permissionMode.rules")} title={t("permissionMode.rules.askFirst")} editing={editing}
        mark={<span className="flex size-5 items-center justify-center rounded-full bg-warning text-menu"><Pause size={11} fill="currentColor" /></span>} />
      <RuleListCard list="neverAsk" title={t("permissionMode.rules.neverAsk")} editing={editing} startWith={asked?.rule}
        mark={<span className="flex size-5 items-center justify-center rounded-full bg-success text-menu"><Check size={12} /></span>} />
      <p className="px-8 text-[14px] leading-5 text-ink-secondary">{t("permRules.covers")}</p>
      {editing.message && <div className="px-8 text-[14px] leading-5">{editing.message}</div>}
    </div>
  );
}
