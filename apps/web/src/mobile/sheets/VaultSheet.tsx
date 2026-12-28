import { Fragment, useEffect, useRef, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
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
import { LoadingRows } from "./LoadingRows";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { AddLoginDialog } from "@/components/organisms/keys/AddLoginDialog";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { contactCounts, useContactDialog } from "@/components/organisms/keys/VaultContacts";
import { cn } from "@/lib/cn";
import { UntilLoaded } from "@/components/molecules/LoadFailed";
import { NavRow, NoteRow, rowArrowCls, rowCls, rowTitleCls } from "@/components/molecules/Row";
import { Card, Rows } from "@/components/molecules/RowGroup";
import { haptic } from "../haptics";
import type { SheetPageProps } from "./registry";

type VaultEntry = { kind: "login"; value: LoginSummary } | { kind: "secret"; value: SavedSecretSummary };

function VaultTile() {
  return <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary"><KeyRound size={16} /></span>;
}

function VaultContactsSection({ isListAboveWaiting }: { isListAboveWaiting: boolean }) {
  const contacts = useVaultContacts();
  const { value, failed } = contacts;
  const { edit, dialog } = useContactDialog();
  if (isListAboveWaiting) return null;
  return (
    <div data-vault-contacts="" className="px-4">
      <Card label={t("settings.vault.contacts.title")} footnote={(value || failed) && t("settings.vault.contacts.footnote")}>
        {value?.contacts.map((contact) => (
          <Fragment key={contact.id}>
            <NavRow title={contact.name} hint={contact.relation || undefined} value={contactCounts(contact) || undefined} onClick={() => edit(contact)} />
            <KeptVersions of="contact" entry={contact.id} />
          </Fragment>
        ))}
        {value?.contacts.length === 0 && <NoteRow>{t("settings.vault.contacts.empty")}</NoteRow>}
        {!value && <UntilLoaded of={contacts} failure={t("settings.vault.contacts.loadError")} />}
        {value && <NavRow title={t("settings.vault.contacts.add")} drill={false} onClick={() => edit("new")} />}
      </Card>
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
        {isWaiting ? <LoadingRows label={t("mobile.vault.loading")} />
          : entries.length ? <Rows><ul>
              {entries.map((entry) => <li key={`${entry.kind}:${entry.value.id}`}><Pressable look="row" onClick={() => { setSelected(entry); setConfirming(false); }} className={cn(rowCls, "min-h-[84px] gap-3")}><VaultTile /><span className="min-w-0 flex-1"><span dir="auto" className={cn(rowTitleCls, "block truncate")}>{title(entry)}</span><span dir="auto" className="block truncate text-body text-ink-secondary">{account(entry)}</span><span className="block truncate text-body text-ink-secondary">{who(entry.value.bots)}</span></span><ChevronRight aria-hidden size={14} className={rowArrowCls} /></Pressable></li>)}
              <li><Pressable look="row" onClick={() => setAdding(true)} className={cn(rowCls, rowTitleCls, "gap-3")}><span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-ink/[0.06]"><Plus size={16} /></span>{t("mobile.vault.addLogin")}</Pressable></li>
            </ul></Rows>
          : loginList.value && secretList.value ? <EmptyState tako={{ look: "shades" }} title={t("mobile.vault.empty")} body={t("mobile.vault.emptyHint")} action={{ label: t("mobile.vault.addLogin"), onClick: () => setAdding(true), icon: <Plus aria-hidden size={18} /> }} className="pt-16" />
          : <EmptyState tone="error" tako={{ look: "shades", state: "sad" }} title={t("mobile.vault.loadErrorTitle")} body={t("mobile.vault.loadErrorBody")} action={{ label: t("mobile.vault.retry"), onClick: askAgain }} className="pt-16" />}
        <div className="relative h-6">{notRefreshed.length > 0 && <Pressable onClick={() => { for (const list of notRefreshed) void list.askAgain(); }} className="absolute inset-x-0 top-0 truncate px-4 pt-1 text-left text-body text-ink-secondary before:absolute before:-inset-y-2 before:inset-x-0">{t("common.notRefreshed")}</Pressable>}</div>
      </div>
      <VaultContactsSection isListAboveWaiting={isWaiting} />
      <WindowPresence>{adding && <AddLoginDialog bots={state.bots} onClose={() => setAdding(false)} />}</WindowPresence>
      <SheetPush open={Boolean(selected)} onClose={back} title={shown ? title(shown) : undefined}>
        {shown && (
          <div className="px-4 pt-2">
            <div className="flex flex-col gap-5 px-4 pt-3">
              <VaultTile />
              <div><h2 className="text-body font-semibold text-ink-secondary">{t("mobile.vault.account")}</h2><p dir="auto" className="mt-1 break-words text-[16px] text-ink">{account(shown)}</p></div>
              <div><h2 className="text-body font-semibold text-ink-secondary">{t("mobile.vault.access")}</h2><p className="mt-1 text-[16px] text-ink">{who(shown.value.bots)}</p></div>
              {shown.kind === "login" && shown.value.source === "1password" ? <p className="text-body text-ink-secondary">{t("mobile.vault.readOnly")}</p> : <Button look="danger" disabled={removals[shown.kind].busy(shown.value.id)} onClick={() => void remove()}>{confirming ? t("mobile.vault.confirmDelete") : t("mobile.vault.delete")}</Button>}
            </div>
            {removalFailed && <p role="alert" className="px-4 py-4 text-body text-danger">{removalFailed}</p>}
          </div>
        )}
      </SheetPush>
    </Sheet>
  );
}
