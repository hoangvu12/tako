import { useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { KeyRound, MoreHorizontal, Plus } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { LocaleKey } from "@/locales";
import { TextField } from "@/components/atoms/TextField";
import { StatusDot } from "@/components/atoms/StatusDot";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { ClaudeSignIn } from "./ClaudeSignIn";
import { DeviceSignIn } from "./DeviceSignIn";
import { signInProvider } from "@/components/organisms/onboarding/connect-stages";
import { ChatGptPlanStatus } from "./ChatGptPlanStatus";
import { EngineCard } from "./EngineLibrary";
import { CommandRow } from "./CommandRow";
import { EngineSetup } from "./EngineSetup";
import { EngineUpdateNotice, EngineWarningNotice } from "./ServerEngineInstall";
import { Menu, menuGroups, MenuTrigger } from "@/components/molecules/Menu";
import { Card as RowsCard } from "@/components/molecules/RowGroup";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { HintOrError, NavRow, rowCls, rowHintLineCls, RowMark, rowTitleCls } from "@/components/molecules/Row";
import { friendlyError } from "@/lib/plain-error";

export type AccountGroup = "claude" | "chatgpt";

export function accountGroupOf(instance: InstanceInfo): AccountGroup | null {
  if (instance.access === "custom" || instance.access === "api") return null;
  if (instance.driverKind === "claudeAgent") return "claude";
  const method = instance.authentication?.method;
  return instance.snapshot.chatgptPlan === true || ((method === "device-code" || method === "browser-pkce") && signInProvider(instance.driverKind) === "codex")
    ? "chatgpt" : null;
}

type AccountState = "signedIn" | "signedOut" | "unknown" | "unavailable";

function accountState(instance: InstanceInfo): AccountState {
  if (instance.snapshot.state !== "available") return "unavailable";
  return instance.snapshot.authenticated === true ? "signedIn" : instance.snapshot.authenticated === false ? "signedOut" : "unknown";
}

const ADD_ACCOUNT: Record<AccountGroup, LocaleKey> = { claude: "accounts.addClaude", chatgpt: "accounts.addChatgpt" };

export function accountActions(group: AccountGroup, instance: InstanceInfo): { signOut: boolean; remove: boolean } {
  return {
    signOut: accountState(instance) === "signedIn" && instance.authentication?.signOut === true && instance.snapshot.account?.method !== "api-key",
    remove: group === "claude" ? instance.instanceId !== "claude" && instance.claudeAccount?.isDefault !== true : instance.instanceId.startsWith("chatgpt-"),
  };
}

export function accountInUse(
  instance: Pick<InstanceInfo, "instanceId">,
  bots: ReadonlyArray<{ modelSelection: { instanceId: string } }>,
  defaultModel: { instanceId: string } | undefined,
): string | null {
  const usedBy = bots.filter((bot) => bot.modelSelection.instanceId === instance.instanceId).length;
  if (usedBy > 0) return t("accounts.inUse", { count: String(usedBy) });
  return defaultModel?.instanceId === instance.instanceId ? t("accounts.newBotModel") : null;
}

function useLeavingAccount(instance: InstanceInfo) {
  const api = useDeviceApi();
  const { dispatch } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = async (action: "signOut" | "remove") => {
    setBusy(true);
    setError(null);
    try {
      const path = `/api/instances/${encodeURIComponent(instance.instanceId)}${action === "signOut" ? "/auth/sign-out" : ""}`;
      const { instances } = await api(path, action === "signOut" ? { method: "POST" } : { method: "DELETE" });
      dispatch({ type: "instances", instances });
    } catch (cause) {
      setError(friendlyError(cause));
    }
    setBusy(false);
  };
  return { busy, error, leave };
}

function AccountMenu({ group, instance, leaving: { busy, leave }, onRename }: { group: AccountGroup; instance: InstanceInfo; leaving: ReturnType<typeof useLeavingAccount>; onRename: () => void }) {
  const { state } = useStore();
  const [confirm, setConfirm] = useState<"signOut" | "remove" | null>(null);
  const { signOut: canSignOut, remove: canRemove } = accountActions(group, instance);
  const inUse = accountInUse(instance, state.bots, state.config?.defaultModelSelection);
  const run = (action: "signOut" | "remove") => {
    setConfirm(null);
    void leave(action);
  };

  const label = t("accounts.menu", { name: instance.displayName });
  const rows = menuGroups([[
    { key: "rename", heading: canRemove && inUse ? inUse : undefined, label: t("accounts.rename"), onSelect: onRename },
    canSignOut ? { key: "sign-out", label: t("accounts.signOut"), onSelect: () => setConfirm("signOut") } : null,
  ]]);
  return (
    <div className="flex items-center gap-1">
      {canRemove && <Button size="row" look="quiet" disabled={busy || inUse !== null} onClick={() => setConfirm("remove")}
        title={inUse ?? undefined}>
        {t("accounts.remove")}
      </Button>}
      <Menu label={label} rows={rows}>
        <MenuTrigger disabled={busy} render={<IconButton busy={busy} label={label} className="-me-2"><MoreHorizontal size={16} /></IconButton>} />
      </Menu>
      <ConfirmDialog
        open={confirm === "signOut"}
        art={<KeyRound size={24} className="text-ink-secondary" />}
        title={t("accounts.signOutTitle", { name: instance.displayName })}
        body={t(instance.snapshot.chatgptPlan === true ? "confirm.signOutStopsWork" : "confirm.signOut")}
        confirmLabel={t("accounts.signOut")}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("signOut")}
      />
      <ConfirmDialog
        open={confirm === "remove"}
        art={<KeyRound size={24} className="text-ink-secondary" />}
        title={t("accounts.removeTitle", { name: instance.displayName })}
        body={t("confirm.accountRemove")}
        confirmLabel={t("accounts.remove")}
        tone="neutral"
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("remove")}
      />
    </div>
  );
}

function RenameForm({ instance, onDone }: { instance: InstanceInfo; onDone: () => void }) {
  const api = useDeviceApi();
  const { dispatch } = useStore();
  const [name, setName] = useState(instance.displayName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const next = name.trim();
    if (!next || next === instance.displayName) return onDone();
    setSaving(true);
    setError(null);
    try {
      const { instances } = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ displayName: next }) });
      dispatch({ type: "instances", instances });
      onDone();
    } catch (cause) {
      setError(friendlyError(cause));
    }
    setSaving(false);
  };
  return (
    <FormDialog data-panel-modal="rename-account" title={t("accounts.rename")} busy={saving} canSave={Boolean(name.trim())}
      error={error ?? undefined} onSave={save} onClose={onDone}>
      <FormField label={t("accounts.nameLabel")}>
        <TextField value={name} onValueChange={setName} maxLength={80} autoFocus disabled={saving}
          aria-label={t("accounts.nameLabel")} />
      </FormField>
    </FormDialog>
  );
}

function AccountRow({ group, instance, signingIn, onSignIn, onSignInDone }: {
  group: AccountGroup;
  instance: InstanceInfo;
  signingIn: boolean;
  onSignIn: () => void;
  onSignInDone: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const leaving = useLeavingAccount(instance);
  const state = accountState(instance);
  const account = instance.snapshot.account;
  const detail = state === "signedIn"
    ? account?.method === "api-key" ? t("accounts.apiKey") : [account?.email, account?.organization].filter(Boolean).join(" · ") || t("accounts.signedIn")
    : state === "signedOut" ? t("accounts.notSignedIn")
    : state === "unknown" ? t("accounts.unknown")
    : instance.snapshot.reason ?? t("onboarding.engines.needsSetup");

  return (
    <li data-account={instance.instanceId} data-account-state={state} className={cn(rowCls, "flex-col items-stretch gap-1.5")}>
      <div className="flex min-w-0 items-center gap-[var(--row-gap,8px)]">
        <RowMark><StatusDot tone={state === "signedIn" ? "success" : state === "signedOut" ? "warning" : "off"} /></RowMark>
        <div className="min-w-0 flex-1">
          <div data-row-title="" className={cn(rowTitleCls, "truncate")} title={instance.displayName}>{instance.displayName}</div>
          <div data-row-hint="" className={rowHintLineCls} title={leaving.error ? undefined : detail}>{leaving.error ? <HintOrError hint={detail} error={leaving.error} /> : detail}</div>
        </div>
        {state !== "signedIn" && state !== "unavailable" && !signingIn && (
          <Button size="row" look={state === "signedOut" ? "primary" : "secondary"} onClick={onSignIn}>
            {t("accounts.signIn")}
          </Button>
        )}
        <AccountMenu group={group} instance={instance} leaving={leaving} onRename={() => setRenaming(true)} />
      </div>
      <WindowPresence>{renaming && <RenameForm key="rename-form" instance={instance} onDone={() => setRenaming(false)} />}</WindowPresence>
      {signingIn && (
        <div className="ps-[calc(24px+var(--row-gap,8px))]">
          {group === "claude"
            ? <>
              <ClaudeSignIn instanceId={instance.instanceId} autoStart onDone={onSignInDone} />
              {instance.claudeAccount?.signInCommand && <CommandRow command={instance.claudeAccount.signInCommand} actionLabel={t("engineSetup.openSignIn")} compact />}
            </>
            : <DeviceSignIn instanceId={instance.instanceId} provider="codex" browserPkce={instance.authentication?.method === "browser-pkce"} autoStart onDone={onSignInDone} />}
        </div>
      )}
      {group === "chatgpt" && state === "signedIn" && instance.snapshot.chatgptPlan && (
        <div className="ps-[calc(24px+var(--row-gap,8px))]"><ChatGptPlanStatus /></div>
      )}
    </li>
  );
}

export function AddAccount({ label, endpoint, extra, folder: offerFolder = false, onAdded }: {
  label: string;
  endpoint: string;
  extra?: Record<string, unknown>;
  folder?: boolean;
  onAdded: (instanceId: string, displayName: string) => void;
}) {
  const api = useDeviceApi();
  const { dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    const displayName = name.trim();
    if (saving || !displayName) return;
    setSaving(true);
    setError(null);
    try {
      const body = { displayName, ...extra, ...(offerFolder && folder.trim() ? { configDir: folder.trim() } : {}) };
      const created = await api(endpoint, { method: "POST", body: JSON.stringify(body) });
      dispatch({ type: "instances", instances: created.instances });
      setOpen(false);
      setName("");
      setFolder("");
      const added = (created.instances as InstanceInfo[]).find((entry) => entry.instanceId === created.instanceId);
      onAdded(created.instanceId, added?.displayName ?? displayName);
    } catch (cause) {
      setError(friendlyError(cause));
    }
    setSaving(false);
  };

  return (
    <>
      <NavRow data-add-account-row={endpoint} icon={Plus} title={label} drill={false} onClick={() => setOpen(true)} />
      <WindowPresence>{open && (
        <FormDialog key="add-account" data-panel-modal="add-account" title={label} description={offerFolder ? t("settings.s2.accounts.folderHint") : undefined}
          saveLabel={t("accounts.addSubmit")} canSave={Boolean(name.trim())} busy={saving} error={error ?? undefined}
          onSave={add} onClose={() => { setOpen(false); setError(null); }}>
          <div data-add-account={endpoint} className="contents">
            <FormField label={t("accounts.nameLabel")}>
              <TextField value={name} onValueChange={setName} placeholder={t("accounts.namePlaceholder")} maxLength={80} autoFocus required disabled={saving} />
            </FormField>
            {offerFolder && (
              <FormField label={t("settings.s2.accounts.folder")}>
                <TextField value={folder} onValueChange={setFolder} placeholder="~/.claude-work" maxLength={4096} spellCheck={false} disabled={saving}
                  aria-label={t("accounts.folderToggle")} />
              </FormField>
            )}
          </div>
        </FormDialog>
      )}</WindowPresence>
    </>
  );
}

export function AccountsCard({ group, accounts, advanced }: { group: AccountGroup; accounts: InstanceInfo[]; advanced?: ReactNode }) {
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const primary = accounts[0]!;
  const installed = accounts.some((instance) => instance.snapshot.state === "available");
  return (
    <EngineCard instance={primary}>
      {!installed ? <EngineSetup instance={primary} rows /> : (
        <RowsCard>
          <ul data-accounts={group} className="contents">
            {accounts.map((instance) => (
              <AccountRow key={instance.instanceId} group={group} instance={instance}
                signingIn={signingIn === instance.instanceId}
                onSignIn={() => setSigningIn(instance.instanceId)}
                onSignInDone={() => setSigningIn((current) => current === instance.instanceId ? null : current)} />
            ))}
          </ul>
          <AddAccount label={t(ADD_ACCOUNT[group])} endpoint={`/api/instances/${group}-accounts`} folder={group === "claude"} onAdded={setSigningIn} />
        </RowsCard>
      )}
      {(primary.snapshot.update || primary.snapshot.warning) && (
        <RowsCard>
          {primary.snapshot.update && <EngineUpdateNotice update={primary.snapshot.update} instance={primary} />}
          {primary.snapshot.warning && <EngineWarningNotice warning={primary.snapshot.warning} />}
        </RowsCard>
      )}
      {advanced}
    </EngineCard>
  );
}
