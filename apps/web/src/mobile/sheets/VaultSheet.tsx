import { Fragment, useEffect, useRef, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { KeyRound, Plus } from "../../icons";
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
import { UntilLoaded } from "@/components/molecules/LoadFailed";
import { Problem } from "@/components/molecules/Problem";
import { ItemRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { Card, Rows } from "@/components/molecules/RowGroup";
import { haptic } from "../haptics";
import type { SheetPageProps } from "./registry";

type VaultEntry = { kind: "login"; value: LoginSummary } | { kind: "secret"; value: SavedSecretSummary };
const keyOf = (entry: VaultEntry) => `${entry.kind}:${entry.value.id}`;
const isKeptElsewhere = (entry: VaultEntry) => entry.kind === "login" && entry.value.source === "1password";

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
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = entries.find((entry) => keyOf(entry) === selectedKey) ?? null;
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
  const back = () => { setSelectedKey(null); setConfirming(false); };
  const remove = async () => {
    if (!selected || removals[selected.kind].busy(selected.value.id) || isKeptElsewhere(selected)) return;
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
              {entries.map((entry) => <li key={keyOf(entry)}><NavRow icon={KeyRound} title={title(entry)} hint={`${account(entry)} · ${who(entry.value.bots)}`} onClick={() => { setSelectedKey(keyOf(entry)); setConfirming(false); }} /></li>)}
              <li><NavRow icon={Plus} title={t("mobile.vault.addLogin")} drill={false} onClick={() => setAdding(true)} /></li>
            </ul></Rows>
          : loginList.value && secretList.value ? <EmptyState tako={{ look: "shades" }} title={t("mobile.vault.empty")} body={t("mobile.vault.emptyHint")} action={{ label: t("mobile.vault.addLogin"), onClick: () => setAdding(true), icon: <Plus aria-hidden size={18} /> }} className="pt-16" />
          : <EmptyState tone="error" tako={{ look: "shades", state: "sad" }} title={t("mobile.vault.loadErrorTitle")} body={t("mobile.vault.loadErrorBody")} action={{ label: t("common.tryAgain"), onClick: askAgain }} className="pt-16" />}
        <div className="relative h-6">{notRefreshed.length > 0 && <Pressable onClick={() => { for (const list of notRefreshed) void list.askAgain(); }} className="absolute inset-x-0 top-0 truncate px-4 pt-1 text-left text-body text-ink-secondary before:absolute before:-inset-y-2 before:inset-x-0">{t("common.notRefreshed")}</Pressable>}</div>
      </div>
      <VaultContactsSection isListAboveWaiting={isWaiting} />
      <WindowPresence>{adding && <AddLoginDialog bots={state.bots} onClose={() => setAdding(false)} />}</WindowPresence>
      <SheetPush open={Boolean(selected)} onClose={back} title={shown ? title(shown) : undefined}>
        {shown && (
          <div className="flex flex-col gap-5 px-4 pt-2">
            <Card footnote={isKeptElsewhere(shown) && t("mobile.vault.readOnly")}>
              <ItemRow title={t("mobile.vault.account")} hint={account(shown)} />
              <ItemRow title={t("mobile.vault.access")} hint={who(shown.value.bots)} />
            </Card>
            {!isKeptElsewhere(shown) && <Button look="danger" disabled={removals[shown.kind].busy(shown.value.id)} onClick={() => void remove()}>{confirming ? t("mobile.vault.confirmDelete") : t("mobile.vault.delete")}</Button>}
            <Problem>{removalFailed}</Problem>
          </div>
        )}
      </SheetPush>
    </Sheet>
  );
}
