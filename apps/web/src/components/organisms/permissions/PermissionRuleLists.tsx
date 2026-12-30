import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { t } from "@/lib/i18n";
import { ruleToEdit } from "@/lib/permission-card";
import { wishIn } from "@/lib/permission-settings";
import { api, useStore } from "@/state/store";
import { listIsFull, RULE_MAX_CHARS, rulesOf, type PermissionRules, type RuleList } from "../../../../../../packages/shared/permission-rules";
import { TextField } from "@/components/atoms/TextField";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { RowSection, Rows } from "@/components/molecules/RowGroup";
import { rowCls, rowTitleCls } from "@/components/molecules/Row";
import { Problem } from "@/components/molecules/Problem";
import { WishLimit } from "./WishLimit";

const textCls = "text-label tracking-[0.015em]";
const REVEALED = "opacity-0 transition-opacity duration-[120ms] group-hover/row:opacity-100 group-focus-within/row:opacity-100 touch:opacity-100";

export interface RuleEditing {
  rules: PermissionRules;
  saving: boolean;
  failed: string;
  add(list: RuleList, rule: string): Promise<boolean>;
  change(list: RuleList, from: string, to: string): Promise<boolean>;
  remove(list: RuleList, rule: string): Promise<boolean>;
}

export function useRuleEditing(): RuleEditing {
  const { state, dispatch } = useStore();
  const config = state.config;
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");
  const send = async (method: "POST" | "PATCH", change: Record<string, string>): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setFailed("");
    try {
      const { rules }: { rules: PermissionRules } = await api("/api/permission-rules", { method, body: JSON.stringify(change) });
      if (config?.permissions) dispatch({ type: "configStatus", config: { ...config, permissions: { ...config.permissions, rules } } });
      return true;
    } catch (cause) {
      setFailed(friendlyError(cause, t("permRules.error")));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return {
    rules: rulesOf(config?.permissions?.rules), saving,
    failed,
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
  const ready = text.trim().length > 0;
  return (
    <form data-permission-rule-field="" className={cn(rowCls, "gap-1")} onSubmit={(event) => { event.preventDefault(); if (ready && !saving) onSave(text); }}>
      <TextField
        autoFocus
        size="row"
        value={text}
        maxLength={RULE_MAX_CHARS}
        aria-label={t("permRules.placeholder")}
        placeholder={t("permRules.placeholder")}
        onValueChange={setText}
        onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onCancel(); } }}
        className="me-2 min-w-0 flex-1"
      />
      <IconButton type="submit" square size="row" label={t("permRules.save")} busy={saving} disabled={!ready}><Icon name="check" size={14} /></IconButton>
      <IconButton square size="row" className="-me-[7px]" label={t("approval.action.cancel")} onClick={onCancel}><Icon name="close" size={14} /></IconButton>
    </form>
  );
}

type Open = { adding: true } | { rule: string } | null;

function RuleListCard({ list, title, mark, editing, startWith }: { list: RuleList; title: string; mark: ReactNode; editing: RuleEditing; startWith?: string }) {
  const rules = editing.rules[list];
  const [open, setOpen] = useState<Open>(startWith && rules.includes(startWith) ? { rule: startWith } : null);
  const full = listIsFull(rules);
  const close = () => setOpen(null);
  const closeIfSaved = (saved: boolean) => { if (saved) close(); };
  return (
    <section data-permission-rules={list} aria-label={title}><Rows className="sm:[--row-min:40px]">
      <div className={cn(rowCls, "gap-2")}>
        {mark}
        <h4 data-row-title="" className={rowTitleCls}>{title}</h4>
      </div>
      {rules.map((rule) => open && "rule" in open && open.rule === rule
        ? <RuleField key={rule} start={rule} saving={editing.saving} onCancel={close} onSave={(to) => void editing.change(list, rule, to).then(closeIfSaved)} />
        : (
          <div key={rule} data-permission-rule="" className={cn(rowCls, "group/row flex-wrap gap-x-1 gap-y-0.5")}>
            <p className={cn(textCls, "min-w-0 flex-1 wrap-break-word text-ink-secondary")}>{wishIn(rule).short}</p>
            <span className={cn(REVEALED, "-me-[7px] flex shrink-0 gap-1")}>
              <IconButton square size="row" label={t("permCard.editRule")} disabled={editing.saving} onClick={() => setOpen({ rule })}><Icon name="pencil" size={14} /></IconButton>
              <IconButton square size="row" label={t("permRules.remove")} disabled={editing.saving} onClick={() => void editing.remove(list, rule)}><Icon name="trash" size={14} /></IconButton>
            </span>
            <WishLimit limit={wishIn(rule).limit} />
          </div>
        ))}
      {open && "adding" in open && <RuleField start="" saving={editing.saving} onCancel={close} onSave={(rule) => void editing.add(list, rule).then(closeIfSaved)} />}
      <Pressable look="row" disabled={full || editing.saving} title={full ? t("permRules.full") : undefined} onClick={() => setOpen({ adding: true })} data-permission-add-rule=""
        className={cn(rowCls, textCls, "gap-2 text-ink-secondary")}>
        <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center"><Icon name="plus" size={12} /></span>
        {t("permissionMode.rules.add")}
      </Pressable>
      {full && <p role="note" className={cn(rowCls, textCls, "text-ink-secondary")}>{t("permRules.full")}</p>}
    </Rows></section>
  );
}

export function RuleLists({ resting = false }: { resting?: boolean }) {
  const editing = useRuleEditing();
  const [asked] = useState(() => ruleToEdit(false));
  useEffect(() => { ruleToEdit(true); }, []);
  return (
    <RowSection label={t("permissionMode.rules")} hint={t("permRules.covers")} data-settings-block="permission-rules">
      <div className={cn("flex flex-col gap-2.5", resting && "opacity-50")}>
        <RuleListCard list="askFirst" title={t("permissionMode.rules.askFirst")} editing={editing} mark={<RuleMark className="bg-warning"><Icon name="pause" size={8} variant="filled" /></RuleMark>} />
        <RuleListCard list="neverAsk" title={t("permissionMode.rules.neverAsk")} editing={editing} startWith={asked?.rule} mark={<RuleMark className="bg-success"><Icon name="check" size={9} /></RuleMark>} />
        <Problem at="inline">{editing.failed}</Problem>
      </div>
    </RowSection>
  );
}
