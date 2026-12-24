import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";

import { approvalModeOptionsFor, approvalModeSelectionRequiresLocalDesktop, shownApprovalMode } from "@/lib/approval-mode-options";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore, type Bot } from "@/state/store";
import { useTeamPeople } from "@/state/team-people";
import type { ApprovalMode } from "../../../../../../packages/shared/approval-mode";
import { effectiveOutboundPolicy, reviewsEmail, type OutboundPolicy } from "../../../../../../packages/shared/outbound";
import { allowedName } from "@/lib/settings-change";
import { SETTINGS_ALLOW_KEY } from "../../../../../../packages/shared/settings-change";
import type { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { CommandAllowlistDialog } from "../../CommandAllowlistDialog";
import { LocalComputerAutoWarning } from "../../LocalComputerAutoWarning";
import { Card, FormDialog, FormField, NavRow, NoteRow, rowCls, SelectRow, SwitchRow, useSubPage } from "../../ListRows";
import { RowIconButton, textFieldCls } from "../../ui/GrokDialog";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function PermissionsSheet({ bot, derived }: { bot: Bot; derived: Derived }) {
  const { patch, engine, canCoordinate, approvalMode, trustedModesAvailable, currentChief } = derived;
  const { state, dispatch } = useStore();
  const team = useTeamPeople();
  const sub = useSubPage();
  const ownerOrAdmin = useOwnerOrAdmin();
  const [localAutoWarning, setLocalAutoWarning] = useState<string | null>(null);
  const [allowlistOpen, setAllowlistOpen] = useState(false);
  const driverKind = engine?.driverKind ?? "";
  const approvalOptions = approvalModeOptionsFor(driverKind, trustedModesAvailable);
  const shownApproval = shownApprovalMode(driverKind, approvalMode);
  const approvalHint = approvalOptions.find((option) => option.mode === shownApproval)?.description;
  const applyFullEverywhere = () => dispatch({ type: "updateBot", botId: bot.id, patch: { approvalMode: "full", applyToAllThreads: true } });
  const setApprovalMode = (mode: ApprovalMode) => {
    if (mode === approvalMode) return;
    if (mode === "full") applyFullEverywhere();
    else if (mode === "auto" && bot.computer === "local") setLocalAutoWarning(bot.id);
    else patch({ approvalMode: mode });
  };
  const peerNames = Array.isArray(bot.peers) ? bot.peers.flatMap((id) => state.bots.find((other) => other.id === id && !other.hidden)?.name ?? []) : null;
  const otherChief = currentChief && currentChief.id !== bot.id ? currentChief : null;
  const alwaysAllowed = bot.alwaysAllow?.length ?? 0;
  if ((sub.stack?.at(-1)?.id ?? sub.at) === "always") return <AlwaysPage bot={bot} patch={patch} />;

  return (
    <>
      {!team && (
        <Card data-sheet-group="chief">
          <SwitchRow
            data-sheet-row="chief"
            title={t("botPanel.ui.permissionsChiefTitle")}
            hint={!canCoordinate ? t("botPanel.sheet.chiefNoModel")
              : !bot.chiefOfStaff && otherChief ? t("botPanel.sheet.chiefTakesOver", { current: otherChief.name })
                : t("botPanel.sheet.chiefHint")}
            label={t("botPanel.ui.permissionsChiefTitle")}
            checked={Boolean(bot.chiefOfStaff)}
            disabled={!bot.chiefOfStaff && !canCoordinate}
            onChange={() => patch({ chiefOfStaff: !bot.chiefOfStaff })}
          />
        </Card>
      )}

      <Card label={t("botPanel.sheet.peers")} data-sheet-group="peers">
        <SwitchRow
          title={t("botPanel.sheet.peersRow")}
          label={t("botPanel.ui.permissionsPeersTitle")}
          checked={Boolean(bot.approvePeerComms)}
          disabled={!bot.approvePeerComms && !canCoordinate}
          onChange={() => patch({ approvePeerComms: !bot.approvePeerComms })}
        />
        {peerNames && (
          <NavRow
            drill={false}
            data-sheet-row="peers-only"
            title={peerNames.length ? t("botPanel.sheet.peersOnly", { names: peerNames.join(", ") }) : t("permissions.peers.none")}
            value={t("botPanel.sheet.allowAll")}
            onClick={() => patch({ peers: null, acknowledgePeerScope: true })}
          />
        )}
      </Card>

      <Card
        label={t("botPanel.ui.permissionsApprovalTitle")}
        data-sheet-group="approval"
        footnote={<>
          {approvalHint && <span className="block">{approvalHint}</span>}
          {approvalMode !== "full" && <span className="block">{t("botPanel.approval.newChats")}</span>}
        </>}
      >
        <SelectRow
          data-sheet-row="approval"
          title={t("botPanel.sheet.approvalRow")}
          label={t("botPanel.ui.permissionsApprovalTitle")}
          disabled={Boolean(bot.busy) || approvalModeSelectionRequiresLocalDesktop(approvalMode, trustedModesAvailable)}
          value={shownApproval}
          options={approvalOptions.map((option) => ({ value: option.mode, label: option.label, title: option.description }))}
          onChange={setApprovalMode}
        />
        {approvalMode === "full" && (
          <NavRow drill={false} data-sheet-row="full-everywhere" title={t("botPanel.sheet.fullEverywhere")} value={t("botPanel.sheet.apply")} onClick={applyFullEverywhere} />
        )}
        {ownerOrAdmin === true && <NavRow data-sheet-row="allowlist" title={t("botPanel.sheet.allowlist")} onClick={() => setAllowlistOpen(true)} />}
        <NavRow
          data-sheet-row="always"
          title={t("botPanel.ui.botAccessAlwaysTitle")}
          value={alwaysAllowed ? String(alwaysAllowed) : t("botPanel.sheet.nothingYet")}
          onClick={() => sub.open("always", t("botPanel.ui.botAccessAlwaysTitle"))}
        />
      </Card>

      <Sending key={bot.id} bot={bot} fullAccess={approvalMode === "full"} onChange={(outbound) => patch({ outbound })} onReviewEmail={(emailReview) => patch({ emailReview })} />

      {allowlistOpen && <CommandAllowlistDialog key={`command-allowlist:${bot.id}`} botId={bot.id} botName={bot.name} onClose={() => setAllowlistOpen(false)} />}
      <LocalComputerAutoWarning
        open={localAutoWarning !== null}
        onCancel={() => setLocalAutoWarning(null)}
        onConfirm={() => {
          const target = localAutoWarning;
          setLocalAutoWarning(null);
          if (target) dispatch({ type: "updateBot", botId: target, patch: { approvalMode: "auto", acknowledgeLocalAuto: true } });
        }}
      />
    </>
  );
}

function AlwaysPage({ bot, patch }: { bot: Bot; patch: Derived["patch"] }) {
  const entries = bot.alwaysAllow ?? [];
  return (
    <Card footnote={t("botAccess.always.description")} data-sheet-group="always">
      {entries.length === 0 && <NoteRow>{t("botAccess.always.empty")}</NoteRow>}
      {entries.map((entry) => (
        <div key={entry} className={cn(rowCls, "group/row py-0.5")}>
          <span className={cn("min-w-0 flex-1 truncate text-ink", entry === SETTINGS_ALLOW_KEY ? "text-[13px] leading-[18px]" : "font-mono text-[12px] leading-4")}>{allowedName(entry)}</span>
          <RowIconButton reveal endsRow icon="trash" label={t("botPanel.ui.botAccessAlwaysRemove", { entry: allowedName(entry) })} onClick={() => patch({ alwaysAllow: entries.filter((key) => key !== entry) })} />
        </div>
      ))}
    </Card>
  );
}

function Sending({ bot, fullAccess, onChange, onReviewEmail }: { bot: Bot; fullAccess: boolean; onChange: (policy: OutboundPolicy) => void; onReviewEmail: (on: boolean) => void }) {
  const policy = effectiveOutboundPolicy(bot.outbound, fullAccess);
  const [today, setToday] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/bots/${bot.id}/outbound`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { today?: number } | null) => {
        if (alive && typeof body?.today === "number") setToday(body.today);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bot.id, bot.outbound]);

  return (
    <Card label={t("botPanel.ui.permissionsOutboundTitle")} data-sheet-group="sending">
      <SelectRow
        data-sheet-row="sending"
        title={t("botPanel.sheet.sendingRow")}
        label={t("botPanel.ui.permissionsOutboundTitle")}
        value={policy.policy}
        options={[{ value: "ask", label: t("botPanel.ui.permissionsOutboundAsk") }, { value: "allow", label: t("botPanel.ui.permissionsOutboundAllow") }]}
        onChange={(value) => onChange({ policy: value, dailyCap: policy.dailyCap })}
      />
      {policy.policy === "allow" && (
        <NavRow
          data-sheet-row="per-day"
          title={t("botPanel.sheet.perDay")}
          hint={today === null ? undefined : t("permissions.outbound.usedToday", { today, cap: policy.dailyCap })}
          value={String(policy.dailyCap)}
          onClick={() => setEditing(true)}
        />
      )}
      <SwitchRow
        data-sheet-row="email-review"
        title={t("permissions.emailReview.title")}
        hint={t(reviewsEmail(bot) ? "permissions.emailReview.on" : "permissions.emailReview.off")}
        checked={reviewsEmail(bot)}
        onChange={() => onReviewEmail(!reviewsEmail(bot))}
      />
      <AnimatePresence>{editing && <DailyCapDialog key="daily-cap-dialog" cap={policy.dailyCap} onClose={() => setEditing(false)} onSave={(dailyCap) => { onChange({ policy: policy.policy, dailyCap }); setEditing(false); }} />}</AnimatePresence>
    </Card>
  );
}

function DailyCapDialog({ cap, onSave, onClose }: { cap: number; onSave: (cap: number) => void; onClose: () => void }) {
  const [value, setValue] = useState(String(cap));
  const parsed = Number(value);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000;
  return (
    <FormDialog
      data-panel-modal="per-day"
      title={t("botPanel.sheet.perDay")}
      canSave={valid && parsed !== cap}
      onSave={() => onSave(parsed)}
      onClose={onClose}
      nativeForm={{
        fields: [{
          id: "cap",
          label: t("botPanel.sheet.perDay"),
          value: String(cap),
          kind: "number",
          integer: true,
          min: 1,
          max: 1000,
          required: true,
          autoFocus: true,
        }],
        onSaved: (values) => {
          const next = Number((values.cap ?? "").trim());
          if (Number.isInteger(next) && next >= 1 && next <= 1000 && next !== cap) onSave(next);
        },
      }}
    >
      <FormField label={t("botPanel.sheet.perDay")}>
        <input
          data-autofocus
          type="number"
          min={1}
          max={1000}
          value={value}
          aria-label={t("botPanel.sheet.perDay")}
          onChange={(event) => setValue(event.target.value)}
          className={`${textFieldCls} tabular-nums`}
        />
      </FormField>
    </FormDialog>
  );
}
