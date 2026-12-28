import { Fragment, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { ChevronRight, KeyRound, Plus } from "../../icons";
import { t } from "@/lib/i18n";
import { useLoginRemovals, useLogins } from "@/state/server-data/logins";
import { useSavedSecrets, useSecretRemovals } from "@/state/server-data/saved-secrets";
import { useVaultContacts } from "@/state/server-data/vault-contacts";
import { useStore } from "@/state/store";
import type { LoginBots, LoginSummary } from "../../../../../packages/shared/logins";
import type { SavedSecretSummary } from "../../../../../packages/shared/saved-secrets";
import { Sheet } from "../Sheet";
import { SheetPush } from "../SheetPush";
import { EmptyState } from "../Illustration";
import { AddLoginDialog } from "@/components/organisms/keys/AddLoginDialog";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { contactCounts, useContactDialog } from "@/components/organisms/keys/VaultContacts";
import { SettingsRow, SettingsSection } from "./SettingsRow";
import { haptic } from "../haptics";
import type { SheetPageProps } from "./registry";

type VaultEntry = { kind: "login"; value: LoginSummary } | { kind: "secret"; value: SavedSecretSummary };

function VaultTile() {
  return <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary"><KeyRound size={16} /></span>;
}

function VaultContactsSection({ isListAboveWaiting }: { isListAboveWaiting: boolean }) {
  const { value, failed, askAgain } = useVaultContacts();
  const { edit, dialog } = useContactDialog();
  if (isListAboveWaiting) return null;
  return (
    <div data-vault-contacts="">
      <SettingsSection card title={t("settings.vault.contacts.title")} hint={(value || failed) && t("settings.vault.contacts.footnote")}>
        {value?.contacts.map((contact) => (
          <Fragment key={contact.id}>
            <SettingsRow label={contact.name} detail={contact.relation || undefined} value={contactCounts(contact) || undefined} onClick={() => edit(contact)} />
            <KeptVersions of="contact" entry={contact.id} />
          </Fragment>
        ))}
        {value?.contacts.length === 0 && <p className="px-4 py-3 text-[14px] leading-5 text-ink-secondary">{t("settings.vault.contacts.empty")}</p>}
        {!value && !failed && <div aria-busy="true" className="min-h-[52px]" />}
        {!value && failed && <p role="alert" className="px-4 py-3 text-[14px] leading-5 text-ink-secondary">{t("settings.vault.contacts.loadError")}</p>}
        {!value && failed && <SettingsRow label={t("common.tryAgain")} chevron={false} onClick={() => void askAgain()} />}
        {value && <SettingsRow label={t("settings.vault.contacts.add")} chevron={false} onClick={() => edit("new")} />}
      </SettingsSection>
      {dialog}
    </div>
  );
}

export function VaultSheet({ open, onClose }: SheetPageProps<"vault">) {
  const { state } = useStore();
  const loginList = useLogins(), secretList = useSavedSecrets(), contactList = useVaultContacts();
  const removals = { login: useLoginRemovals(), secret: useSecretRemovals() };
  const lists = [loginList, secretList];
  const failed = lists.some((list) => list.failed);
  const isWaiting = !failed && lists.some((list) => !list.value);
  const entries: VaultEntry[] = loginList.value && secretList.value ? [
    ...loginList.value.logins.map((value): VaultEntry => ({ kind: "login", value })),
    ...secretList.value.secrets.map((value): VaultEntry => ({ kind: "secret", value })),
  ] : [];
  const notRefreshed = isWaiting ? [] : [...lists, contactList].filter((list) => list.value && list.failed);
  const askAgain = () => { for (const list of lists) if (list.failed) void list.askAgain(); };
  const [selected, setSelected] = useState<VaultEntry | null>(null);
  const lastSelected = useRef<VaultEntry | null>(null);
  if (selected) lastSelected.current = selected;
  const shown = selected ?? lastSelected.current;
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { if (failed) haptic("error"); }, [failed]);
  useEffect(() => { if (!confirming) return; const timer = window.setTimeout(() => setConfirming(false), 3000); return () => window.clearTimeout(timer); }, [confirming]);
  const who = (bots: LoginBots) => {
    if (bots === "all") return t("mobile.vault.allBots");
    if (!bots.length) return t("mobile.vault.noBots");
    return t("mobile.vault.botAccess", { names: bots.map((id) => state.bots.find((bot) => bot.id === id)?.name ?? t("mobile.vault.unknownBot")).join(", ") });
  };
  const title = (entry: VaultEntry) => entry.kind === "login" ? entry.value.site : entry.value.label;
  const account = (entry: VaultEntry) => entry.kind === "login" ? entry.value.username || t("mobile.vault.noAccount") : t("mobile.vault.secret");
  const back = () => { setSelected(null); setConfirming(false); };
  const remove = async () => {
    if (!selected || removals[selected.kind].busy(selected.value.id) || selected.kind === "login" && selected.value.source === "1password") return;
    if (!confirming) { setConfirming(true); return; }
    if (await removals[selected.kind].remove(selected.value.id)) return back();
    setConfirming(false);
    haptic("error");
  };
  const removalFailed = shown && removals[shown.kind].failed(shown.value.id);
  return (
    <Sheet open={open} onClose={onClose} full title={t("mobile.vault.title")}>
      <div className="px-4">
        {isWaiting ? <div role="status" aria-label={t("mobile.vault.loading")}>{[0, 1, 2].map((key) => <div key={key} aria-hidden className="flex min-h-[84px] items-center gap-3 px-4 py-3"><span className="size-7 shrink-0 rounded-full bg-ink/[0.06]" /><span className="flex-1 space-y-2"><span className="block h-4 w-2/5 rounded-full bg-ink/[0.06]" /><span className="block h-3 w-3/5 rounded-full bg-ink/[0.05]" /></span></div>)}</div>
          : entries.length ? <ul data-settings-card="" className="flex flex-col gap-[2px] overflow-hidden rounded-[16px] [&>*]:bg-menu [&_.mobile-row]:rounded-none">
              {entries.map((entry) => <li key={`${entry.kind}:${entry.value.id}`}><button type="button" onClick={() => { setSelected(entry); setConfirming(false); }} className="mobile-row flex min-h-[84px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left"><VaultTile /><span className="min-w-0 flex-1"><span dir="auto" className="block truncate text-[16px] font-medium leading-[22px] text-ink">{title(entry)}</span><span dir="auto" className="block truncate text-[14px] leading-5 text-ink-secondary">{account(entry)}</span><span className="block truncate text-[14px] leading-5 text-ink-secondary">{who(entry.value.bots)}</span></span><ChevronRight aria-hidden size={18} className="shrink-0 text-ink-tertiary" /></button></li>)}
              <li><button type="button" onClick={() => setAdding(true)} className="mobile-row flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-[16px] font-medium leading-[22px] text-ink"><span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-ink/[0.06]"><Plus size={16} /></span>{t("mobile.vault.addLogin")}</button></li>
            </ul>
          : loginList.value && secretList.value ? <EmptyState tako={{ look: "shades" }} title={t("mobile.vault.empty")} body={t("mobile.vault.emptyHint")} action={{ label: t("mobile.vault.addLogin"), onClick: () => setAdding(true), icon: <Plus aria-hidden size={18} /> }} className="pt-16" />
          : <EmptyState tone="error" tako={{ look: "shades", state: "sad" }} title={t("mobile.vault.loadErrorTitle")} body={t("mobile.vault.loadErrorBody")} action={{ label: t("mobile.vault.retry"), onClick: askAgain }} className="pt-16" />}
        <div className="relative h-6">{notRefreshed.length > 0 && <button type="button" onClick={() => { for (const list of notRefreshed) void list.askAgain(); }} className="absolute inset-x-0 top-0 truncate px-4 pt-1 text-left text-[14px] leading-5 text-ink-secondary before:absolute before:-inset-y-2 before:inset-x-0">{t("common.notRefreshed")}</button>}</div>
      </div>
      <VaultContactsSection isListAboveWaiting={isWaiting} />
      <AnimatePresence>{adding && <AddLoginDialog bots={state.bots} onClose={() => setAdding(false)} />}</AnimatePresence>
      <SheetPush open={Boolean(selected)} onClose={back} title={shown ? title(shown) : undefined}>
        {shown && (
          <div className="px-4 pt-2">
            <div className="flex flex-col gap-5 px-4 pt-3">
              <VaultTile />
              <div><h2 className="text-[14px] font-semibold leading-5 text-ink-secondary">{t("mobile.vault.account")}</h2><p dir="auto" className="mt-1 break-words text-[16px] text-ink">{account(shown)}</p></div>
              <div><h2 className="text-[14px] font-semibold leading-5 text-ink-secondary">{t("mobile.vault.access")}</h2><p className="mt-1 text-[16px] text-ink">{who(shown.value.bots)}</p></div>
              {shown.kind === "login" && shown.value.source === "1password" ? <p className="text-[14px] text-ink-secondary">{t("mobile.vault.readOnly")}</p> : <button type="button" disabled={removals[shown.kind].busy(shown.value.id)} onClick={() => void remove()} className="mobile-press min-h-12 rounded-full bg-danger/10 px-5 text-[16px] font-semibold text-danger disabled:opacity-40">{confirming ? t("mobile.vault.confirmDelete") : t("mobile.vault.delete")}</button>}
            </div>
            {removalFailed && <p role="alert" className="px-4 py-4 text-[14px] leading-5 text-danger">{removalFailed}</p>}
          </div>
        )}
      </SheetPush>
    </Sheet>
  );
}
