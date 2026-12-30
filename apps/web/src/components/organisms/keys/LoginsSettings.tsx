import { useState, useSyncExternalStore, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { TabList, TabPanel, Tabs } from "@/components/atoms/Tabs";
import { Button } from "@/components/atoms/Button";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import type { LoginBots, LoginSummary, OnePasswordStatus } from "../../../../../../packages/shared/logins";
import { activeLocale, t } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useLoginRemovals, useLogins, useLoginSaves } from "@/state/server-data/logins";
import type { Removals } from "@/state/server-data/removals";
import { useSavedSecrets, useSecretRemovals } from "@/state/server-data/saved-secrets";
import { useStore } from "@/state/store";
import { AddLoginDialog, ExactHostChoice } from "./AddLoginDialog";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { SavedSecretDialog } from "./SavedSecretsSettings";
import type { SavedSecretSummary } from "../../../../../../packages/shared/saved-secrets";
import { HintOrError, NoteRow, OpenRow } from "@/components/molecules/Row";
import { Card, groupNoteCls, Rows } from "@/components/molecules/RowGroup";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { Dialog } from "@/components/molecules/Dialog";
import { SearchField } from "@/components/molecules/SearchField";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/atoms/icons/Icon";
import { siteIconUrl } from "@/lib/site-icon";
import { useRelativeNow } from "@/lib/use-relative-now";
import { useSpot } from "@/components/molecules/settings-spot";
import { NotRefreshed, LoadFailed, Waiting } from "@/components/molecules/LoadFailed";
import { OnePasswordConnection } from "./OnePassword";
import { useVaultCopyPlaces, VaultCopyDialog } from "./VaultCopy";
import { Problem } from "@/components/molecules/Problem";

// Security: a row never shows the password, which no route returns.

const SOURCE_KEYS = {
  card: "settings.logins.source.card",
  settings: "settings.logins.source.settings",
  "1password": "settings.logins.source.1password",
} as const;

type VaultRequest = { kind: "login" | "onepassword"; nonce: number };
let vaultRequest: VaultRequest | null = null;
const vaultWatchers = new Set<() => void>();
const subscribeVault = (watch: () => void) => { vaultWatchers.add(watch); return () => { vaultWatchers.delete(watch); }; };
function requestVault(kind: VaultRequest["kind"]) {
  vaultRequest = { kind, nonce: (vaultRequest?.nonce ?? 0) + 1 };
  for (const watch of Array.from(vaultWatchers)) watch();
}

export function VaultNewItem() {
  const spot = useSpot(t("settings.vault.newItem"));
  return (
    <div className="sm:-my-[3px]" data-vault-new="">
      <Menu
        label={t("settings.vault.newItem")}
        rows={[
          { key: "login", label: t("settings.logins.add"), icon: <Icon name="key" size={16} />, onSelect: () => requestVault("login") },
          { key: "onepassword", label: t("settings.logins.onePassword.title"), icon: <Icon name="vault" size={16} />, onSelect: () => requestVault("onepassword") },
        ]}
      >
        <MenuTrigger {...spot} render={
          <Button size="row" look="primary"><span className="flex items-center gap-1">{t("settings.vault.newItem")}<Icon name="chevron-down" size={12} /></span></Button>
        } />
      </Menu>
    </div>
  );
}

const NOT_CONNECTED: OnePasswordStatus = { connected: false };

type VaultTab = "all" | "saved" | "secrets" | "onepassword";

function CheckRemove({ label, confirming, busy, onPress }: { label: string; confirming: boolean; busy: boolean; onPress: () => void }) {
  return (
    <Button size="row" look={confirming ? "danger" : "quiet"} busy={busy} data-vault-remove="" onClick={onPress}
      aria-label={confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.removeFor", { label })}>
      <SteadyLabel words={[t("settings.secrets.removeConfirm"), t("settings.secrets.remove")]}>{confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.remove")}</SteadyLabel>
    </Button>
  );
}

const checkTag = (marked: number | undefined) => marked === undefined ? null : <span className="text-danger" data-vault-needs-check=""> · {t("settings.vault.needsCheck")}</span>;

function RemovalFailureOr({ removals, id, children }: { removals: Removals; id: string; children: ReactNode }) {
  const failed = removals.failed(id);
  return failed ? <HintOrError hint={children} error={failed} /> : children;
}

function KeyTile() {
  return <span className="flex size-6 items-center justify-center rounded-md border border-transparent bg-app text-ink/[0.68]"><Icon name="key" size={14} /></span>;
}

function SiteTile({ site }: { site: string }) {
  const icon = siteIconUrl(site.replace(/^www\./, ""));
  const [loaded, setLoaded] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const shown = loaded === site;
  return (
    <span aria-hidden="true" className={cn("relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border-[0.5px] border-transparent text-small font-medium uppercase text-ink-secondary", !shown && "bg-ink/[0.04]")}>
      {!shown && site.replace(/^www\./, "").charAt(0)}
      {icon && missing !== site && (
        <img src={icon} alt="" width={16} height={16} draggable={false} decoding="async" onLoad={() => setLoaded(site)} onError={() => setMissing(site)}
          className={cn("absolute size-4 object-contain", !shown && "opacity-0")} />
      )}
    </span>
  );
}

export function LoginsSettings() {
  const copySpot = useSpot(t("settings.vault.copyTo"));
  const { state } = useStore();
  const ownerOrAdmin = useOwnerOrAdmin();
  const bots = state.bots.map((bot) => ({ id: bot.id, name: bot.name }));
  const isAllowed = ownerOrAdmin !== false;
  const loginList = useLogins(isAllowed), secretList = useSavedSecrets(isAllowed);
  const { change } = useLoginSaves();
  const loginRemovals = useLoginRemovals(), secretRemovals = useSecretRemovals();
  const logins = loginList.value?.logins ?? [], secrets = secretList.value?.secrets ?? [];
  const onePassword = loginList.value?.onePassword ?? NOT_CONNECTED;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBots, setEditBots] = useState<LoginBots>("all");
  const [editExact, setEditExact] = useState(false);
  const [removeTotp, setRemoveTotp] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [tab, setTab] = useState<VaultTab>("all");
  const now = useRelativeNow();
  const [query, setQuery] = useState("");
  const [openSecret, setOpenSecret] = useState<SavedSecretSummary | null>(null);
  const [removingSecret, setRemovingSecret] = useState<string | null>(null);
  const [connectNonce, setConnectNonce] = useState(0);
  const [copyOpen, setCopyOpen] = useState(false);
  const copyPlaces = useVaultCopyPlaces(ownerOrAdmin === true);
  const request = useSyncExternalStore(subscribeVault, () => vaultRequest, () => vaultRequest);
  const [seen, setSeen] = useState(request?.nonce ?? 0);
  if (request && request.nonce !== seen) {
    setSeen(request.nonce);
    if (request.kind === "login") { setEditing(null); setDeleting(null); setAdding(true); }
    else if (onePassword.connected) setTab("onepassword");
    else setConnectNonce(request.nonce);
  }

  if (!isAllowed) {
    return <Card><NoteRow>{t("settings.logins.adminOnly")}</NoteRow></Card>;
  }

  const botNames = (value: LoginBots) => {
    if (value === "all") return t("settings.logins.allBots");
    const names = value.flatMap((id) => bots.find((bot) => bot.id === id)?.name ?? []);
    return names.length ? names.join(", ") : t("settings.logins.noBots");
  };
  const startEdit = (login: LoginSummary) => {
    setAdding(false);
    setDeleting(null);
    setRemoveTotp(false);
    setEditBots(login.bots);
    setEditExact(login.exactHost);
    setEditing(login.id);
  };
  const removeSecret = async (id: string) => {
    if (removingSecret !== id) { setRemovingSecret(id); return; }
    if (await secretRemovals.remove(id)) setRemovingSecret(null);
  };
  const removeLogin = async (id: string) => {
    if (deleting !== id) { setDeleting(id); return; }
    if (!await loginRemovals.remove(id)) return;
    setDeleting(null);
    setEditing(null);
  };

  const editingLogin = logins.find((login) => login.id === editing);
  const saved = logins.filter((login) => login.source !== "1password");
  const fromVaults = logins.filter((login) => login.source === "1password");
  const tabs: Array<{ id: VaultTab; label: string; count: number }> = [
    { id: "all", label: t("settings.vault.all"), count: logins.length + secrets.length },
    { id: "saved", label: t("settings.section.logins"), count: saved.length },
    { id: "secrets", label: t("settings.vault.secrets"), count: secrets.length },
    ...(onePassword.connected || fromVaults.length ? [{ id: "onepassword" as const, label: t("settings.logins.onePassword.title"), count: fromVaults.length }] : []),
  ];
  if (!tabs.some(({ id }) => id === tab)) setTab("all");
  const words = query.trim().toLowerCase();
  const shown = (tab === "saved" ? saved : tab === "onepassword" ? fromVaults : tab === "secrets" ? [] : logins)
    .filter((login) => !words || `${login.site} ${login.username} ${login.hosts.join(" ")}`.toLowerCase().includes(words));
  const shownSecrets = (tab === "all" || tab === "secrets" ? secrets : []).filter((secret) => !words || secret.label.toLowerCase().includes(words));
  const lists = [loginList, secretList];
  const missing = lists.filter(({ value }) => !value);
  const isWaiting = missing.some(({ failed }) => !failed);
  const isNotRefreshed = missing.length === 0 && lists.some(({ failed }) => failed);
  const nothing = missing.length === 0 && logins.length + secrets.length === 0;
  const askAgain = () => Promise.all(lists.filter(({ failed }) => failed).map((list) => list.askAgain()));
  const secretHint = (secret: SavedSecretSummary) => [botNames(secret.bots),
    secret.lastUsedAt ? t("settings.logins.used", { when: localizedRelativeTime(secret.lastUsedAt, activeLocale(), now) }) : t("settings.logins.neverUsed")].join(" · ");

  return (
    <>
      <section data-settings-block="logins" aria-label={t("settings.section.logins")} className="scroll-mt-4">
        <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-1.5">
        <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-h-7 min-w-0 items-center">
            {!isWaiting && <TabList label={t("settings.section.logins")} tabs={tabs.map(({ id, label, count }) => ({ value: id, label, count }))} />}
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            {!!copyPlaces?.length && !isWaiting && !nothing && (
              <Button size="row" look="quiet" {...copySpot} data-vault-copy="" onClick={() => setCopyOpen(true)}>
                {t("settings.vault.copyTo")}
              </Button>
            )}
            <SearchField value={query} onChange={setQuery} label={t("settings.vault.search")} className="w-[180px] max-w-full max-sm:flex-1" />
          </div>
        </div>
        <TabPanel value={tab} className="flex flex-col gap-1.5">{nothing ? <EmptyNote tako={{ look: "shades" }} title={t("settings.docs.vault.empty")}>{t("settings.docs.vault.emptyBody")}</EmptyNote> : <>
          <Rows>
            {isWaiting ? <Waiting lines={2} /> : <>
              {missing.length > 0 && <LoadFailed askAgain={askAgain}>{t(loginList.value ? "settings.secrets.loadError" : "settings.logins.loadError")}</LoadFailed>}
              {missing.length === 0 && shown.length + shownSecrets.length === 0 && <NoteRow>{words ? t("settings.vault.noMatch") : t("settings.vault.noneHere")}</NoteRow>}
              {!!shown.length && (
                <ul className="flex flex-col" data-logins-list>
                  {shown.map((login) => {
                    const details = [t(SOURCE_KEYS[login.source]), botNames(login.bots),
                      login.lastUsedAt ? t("settings.logins.used", { when: localizedRelativeTime(login.lastUsedAt, activeLocale(), now) }) : t("settings.logins.neverUsed")].join(" · ");
                    const hosts = signInHostsLine(login);
                    const title = <span dir="ltr">{login.site}{login.hasTotp && <span className="font-normal text-ink-secondary"> · {t("settings.logins.twoFactor")}</span>}</span>;
                    const hint = <RemovalFailureOr removals={loginRemovals} id={login.id}><span dir="auto">{login.username || t("settings.logins.noUsername")}{hosts && <span data-login-hosts> · {hosts}</span>}{checkTag(login.needsCheck)}</span></RemovalFailureOr>;
                    return (
                      <OpenRow as="li" key={login.id} data-login-row={login.site} data-login-detail={details} leading={<SiteTile site={login.site} />} title={title} hint={hint} tooltip={details}
                        {...(login.source === "1password" ? {} : { onOpen: () => startEdit(login), disabled: loginRemovals.busy(login.id), label: t("settings.logins.changeFor", { site: login.site }) })}>
                        {login.needsCheck !== undefined && login.source !== "1password" &&
                          <CheckRemove label={login.site} confirming={deleting === login.id && !editing} busy={loginRemovals.busy(login.id)} onPress={() => { setEditing(null); void removeLogin(login.id); }} />}
                      </OpenRow>
                    );
                  })}
                </ul>
              )}
              {!!shownSecrets.length && (
                <ul className="flex flex-col" data-saved-secrets="">
                  {shownSecrets.map((secret) => (
                    <OpenRow as="li" key={secret.id} data-saved-secret={secret.label} leading={<KeyTile />} title={secret.label} hint={<RemovalFailureOr removals={secretRemovals} id={secret.id}>{secretHint(secret)}{checkTag(secret.needsCheck)}</RemovalFailureOr>} onOpen={() => setOpenSecret(secret)} label={secret.label}>
                      {secret.needsCheck !== undefined && <CheckRemove label={secret.label} confirming={removingSecret === secret.id} busy={secretRemovals.busy(secret.id)} onPress={() => void removeSecret(secret.id)} />}
                    </OpenRow>
                  ))}
                </ul>
              )}
            </>}
          </Rows>
          {!isWaiting && <div className="grid max-sm:pt-1 *:[grid-area:1/1]">
            <p data-settings-footnote="" className={cn(groupNoteCls, isNotRefreshed && "invisible")}>{t("settings.vault.footnote")}</p>
            {isNotRefreshed && <div className="ps-[calc(var(--group-words-x)-6px)]"><NotRefreshed of={{ failed: true, askAgain }} /></div>}
          </div>}
        </>}</TabPanel>
        </Tabs>
      </section>
      <WindowPresence>{openSecret && <SavedSecretDialog key="saved-secret" secret={openSecret} hint={secretHint(openSecret)} removals={secretRemovals} onClose={() => setOpenSecret(null)} />}</WindowPresence>
      <WindowPresence>{adding && <AddLoginDialog bots={bots} onClose={() => setAdding(false)} />}</WindowPresence>
      <WindowPresence>{editingLogin && (
        <Dialog data-panel-modal="login" title={editingLogin.site} description={t("logins.private")} onClose={() => setEditing(null)}>
          <LoginForm username={false} replacing compact submitLabel={t("settings.logins.saveChange")} autoFocus
            onCancel={() => setEditing(null)}
            remove={(
                <Button look={deleting === editingLogin.id ? "danger" : "secondary"} busy={loginRemovals.busy(editingLogin.id)}
                onClick={() => void removeLogin(editingLogin.id)}
                aria-label={deleting === editingLogin.id ? t("settings.logins.deleteConfirm") : t("settings.logins.deleteFor", { site: editingLogin.site })}>
                {deleting === editingLogin.id ? t("settings.logins.deleteConfirm") : t("settings.logins.delete")}
                </Button>
            )}
            onSubmit={async (fields) => {
              await change(editingLogin.id, { password: fields.password, totp: fields.totp, removeTotp, bots: editBots, ...(editExact === editingLogin.exactHost ? {} : { exactHost: editExact }) });
              setEditing(null);
            }}>
            {editingLogin.hasTotp && <div className="-mx-2.5 drawer:mx-0"><SwitchRow title={t("settings.logins.removeTotp")} checked={removeTotp} onChange={() => setRemoveTotp(!removeTotp)} /></div>}
            <ExactHostChoice checked={editExact} onChange={setEditExact}
              label={t("settings.logins.exactHostFor", { hosts: editingLogin.hosts.join(", "), site: editingLogin.site })} />
            <LoginBotPicker key={editingLogin.id} value={editBots} onChange={setEditBots} bots={bots} />
            <Problem>{loginRemovals.failed(editingLogin.id)}</Problem>
          </LoginForm>
        </Dialog>
      )}</WindowPresence>
      <OnePasswordConnection status={onePassword} disabled={!loginList.value} bots={bots} botNames={botNames} openNonce={connectNonce} />
      <WindowPresence>{copyOpen && (
        <VaultCopyDialog
          places={copyPlaces ?? []}
          logins={saved}
          secrets={secrets}
          onePassword={onePassword.connected}
          onClose={() => setCopyOpen(false)}
        />
      )}</WindowPresence>
    </>
  );
}

function signInHostsLine(login: LoginSummary): string | null {
  if (login.exactHost) return t("settings.logins.onlyOn", { hosts: login.hosts.join(", ") });
  const elsewhere = login.hosts.filter((host) => host !== login.site);
  return elsewhere.length ? t("settings.logins.signsInOn", { hosts: elsewhere.join(", ") }) : null;
}
