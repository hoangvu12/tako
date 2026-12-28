import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { t } from "@/lib/i18n";
import { ruleToEdit } from "@/lib/permission-card";
import { api, useStore } from "@/state/store";
import { listIsFull, RULE_MAX_CHARS, rulesOf, type PermissionRules, type RuleList } from "../../../../../../packages/shared/permission-rules";
import { Icon } from "@/components/atoms/icons/Icon";
import { rowCls } from "@/components/molecules/ListRows";
import { SettingsGroup } from "@/components/molecules/SettingsPrimitives";
import { RowIconButton } from "@/components/molecules/GrokDialog";

const textCls = "text-[13px] leading-[18px] tracking-[0.015em]";

export interface RuleEditing {
  rules: PermissionRules;
  saving: boolean;
  message: ReactNode;
  add(list: RuleList, rule: string): Promise<void>;
  change(list: RuleList, from: string, to: string): Promise<void>;
  remove(list: RuleList, rule: string): Promise<void>;
}

export function useRuleEditing(): RuleEditing {
  const { state, dispatch } = useStore();
  const config = state.config;
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");
  const send = async (method: "POST" | "PATCH", change: Record<string, string>) => {
    if (saving) return;
    setSaving(true);
    setFailed("");
    try {
      const { rules }: { rules: PermissionRules } = await api("/api/permission-rules", { method, body: JSON.stringify(change) });
      if (config?.permissions) dispatch({ type: "configStatus", config: { ...config, permissions: { ...config.permissions, rules } } });
    } catch (cause) {
      setFailed(friendlyError(cause, t("permRules.error")));
    } finally {
      setSaving(false);
    }
  };
  return {
    rules: rulesOf(config?.permissions?.rules), saving,
    message: failed ? <p role="alert" className="text-danger">{failed}</p> : null,
    add: (list, rule) => send("POST", { list, rule }),
    change: (list, from, to) => send("PATCH", { list, from, to }),
    remove: (list, rule) => send("PATCH", { list, from: rule, to: "" }),
  };
}

function RuleMark({ className, children }: { className: string; children: ReactNode }) {
  return <span aria-hidden="true" className={cn("flex size-4 shrink-0 items-center justify-center rounded-full text-composer", className)}>{children}</span>;
}

function RuleField({ start, saving, onSave, onCancel }: { start: string; saving: boolean; onSave: (rule: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(start);
  const ready = text.trim().length > 0 && !saving;
  return (
    <form data-permission-rule-field="" className={cn(rowCls, "gap-1")} onSubmit={(event) => { event.preventDefault(); if (ready) onSave(text); }}>
      <input
        autoFocus
        value={text}
        maxLength={RULE_MAX_CHARS}
        aria-label={t("permRules.placeholder")}
        placeholder={t("permRules.placeholder")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onCancel(); } }}
        className={cn(textCls, "me-2 h-[30px] min-w-0 flex-1 rounded-[8px] border-[0.5px] border-ink/40 bg-transparent px-2.5 text-ink outline-none placeholder:text-ink-secondary focus-visible:border-ink/70")}
      />
      <RowIconButton icon="check" label={t("permRules.save")} disabled={!ready} onClick={() => onSave(text)} />
      <RowIconButton endsRow icon="close" label={t("approval.action.cancel")} onClick={onCancel} />
    </form>
  );
}

type Open = { adding: true } | { rule: string } | null;

function RuleListCard({ list, title, mark, editing, startWith }: { list: RuleList; title: string; mark: ReactNode; editing: RuleEditing; startWith?: string }) {
  const rules = editing.rules[list];
  const [open, setOpen] = useState<Open>(startWith && rules.includes(startWith) ? { rule: startWith } : null);
  const full = listIsFull(rules);
  const close = () => setOpen(null);
  return (
    <section data-permission-rules={list} aria-label={title} className="flex flex-col rounded-[12px] border-[0.5px] border-transparent bg-composer p-1 [--row-min:40px]">
      <div className={cn(rowCls, "gap-2")}>
        {mark}
        <h4 data-row-title="" className={cn(textCls, "font-normal text-ink")}>{title}</h4>
      </div>
      {rules.map((rule) => open && "rule" in open && open.rule === rule
        ? <RuleField key={rule} start={rule} saving={editing.saving} onCancel={close} onSave={(to) => void editing.change(list, rule, to).then(close)} />
        : (
          <div key={rule} data-permission-rule="" className={cn(rowCls, "group/row gap-1")}>
            <p className={cn(textCls, "min-w-0 flex-1 wrap-break-word text-ink-secondary")}>{rule}</p>
            <RowIconButton reveal icon="pencil" label={t("permCard.editRule")} onClick={() => setOpen({ rule })} />
            <RowIconButton reveal endsRow icon="trash" label={t("permRules.remove")} disabled={editing.saving} onClick={() => void editing.remove(list, rule)} />
          </div>
        ))}
      {open && "adding" in open && <RuleField start="" saving={editing.saving} onCancel={close} onSave={(rule) => void editing.add(list, rule).then(close)} />}
      <button type="button" disabled={full} title={full ? t("permRules.full") : undefined} onClick={() => setOpen({ adding: true })} data-permission-add-rule=""
        className={cn(rowCls, textCls, "gap-2 text-start text-ink-secondary outline-none enabled:cursor-pointer enabled:hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:opacity-50")}>
        <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center"><Icon name="plus" size={12} /></span>
        {t("permissionMode.rules.add")}
      </button>
      {full && <p role="note" className={cn(rowCls, textCls, "text-ink-secondary")}>{t("permRules.full")}</p>}
    </section>
  );
}

export function RuleLists({ resting = false }: { resting?: boolean }) {
  const editing = useRuleEditing();
  const [asked] = useState(() => ruleToEdit(false));
  useEffect(() => { ruleToEdit(true); }, []);
  return (
    <SettingsGroup label={t("permissionMode.rules")} hint={t("permRules.covers")} block="permission-rules">
      <div className={cn("flex flex-col gap-2.5", resting && "opacity-50")}>
        <RuleListCard list="askFirst" title={t("permissionMode.rules.askFirst")} editing={editing} mark={<RuleMark className="bg-warning"><Icon name="pause" size={8} variant="filled" /></RuleMark>} />
        <RuleListCard list="neverAsk" title={t("permissionMode.rules.neverAsk")} editing={editing} startWith={asked?.rule} mark={<RuleMark className="bg-success"><Icon name="check" size={9} /></RuleMark>} />
        {editing.message}
      </div>
    </SettingsGroup>
  );
}
