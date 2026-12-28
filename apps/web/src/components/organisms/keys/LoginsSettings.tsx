import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { EmptyNote } from "@/components/molecules/TakoPicture";
import { Loader2 } from "@/icons";

import type { LoginBots, LoginSummary, OnePasswordStatus, OnePasswordVault } from "../../../../../../packages/shared/logins";
import { activeLocale, t } from "@/lib/i18n";
import { onePasswordSummary } from "@/lib/one-password-summary";
import { localizedRelativeTime } from "@/lib/relative-time";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useLoginRemovals, useLogins, useLoginSaves, useOnePasswordSaves } from "@/state/server-data/logins";
import type { Removals } from "@/state/server-data/removals";
import { useSavedSecrets, useSecretRemovals } from "@/state/server-data/saved-secrets";
import { useStore } from "@/state/store";
import { AddLoginDialog, ExactHostChoice } from "./AddLoginDialog";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { SavedSecretDialog } from "./SavedSecretsSettings";
import type { SavedSecretSummary } from "../../../../../../packages/shared/saved-secrets";
import { ItemRow, LabelAction, NavRow, NoteRow, OpenRow, pillCls, rowCls, SwitchRow } from "@/components/molecules/ListRows";
import { Card, SettingsGroup, SettingsRows, SIMPLE_CARD } from "@/components/molecules/SettingsPrimitives";
import { DialogPane, fieldLabelCls, GrokDialog, mdPrimaryCls, mdSecondaryCls, textFieldCls } from "@/components/molecules/GrokDialog";
import { SearchField } from "@/components/molecules/SearchField";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Select } from "@/components/atoms/Select";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/atoms/icons/Icon";
import { siteIconUrl } from "@/lib/site-icon";
import { friendlyError } from "@/lib/plain-error";
import { useSpot } from "@/components/organisms/settings/settings-spot";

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
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", key, true); };
  }, [open]);
  const pick = (kind: VaultRequest["kind"]) => { setOpen(false); requestVault(kind); };
  const item = "relative flex min-h-[30px] w-full cursor-pointer items-center gap-2 px-3.5 py-1.5 text-start text-[13px] leading-[18px] text-ink before:pointer-events-none before:absolute before:inset-y-0 before:inset-x-1.5 before:rounded-[10px] hover:before:bg-ink/[0.06] focus-visible:outline-none focus-visible:before:bg-ink/[0.06]";
  return (
    <div ref={root} className="relative sm:-my-[3px]" data-vault-new="">
      <button type="button" {...spot} aria-label={t("settings.vault.newItem")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-ink px-3 text-[13px] leading-[18px] text-app hover:bg-ink/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        {t("settings.vault.newItem")}<Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <div role="menu" aria-label={t("settings.vault.newItem")} className="absolute end-0 top-[calc(100%+4px)] z-10 flex min-w-[200px] flex-col gap-0.5 rounded-2xl bg-menu py-1.5 shadow-(--shadow-popover)">
          <button type="button" role="menuitem" aria-label={t("settings.logins.add")} className={item} onClick={() => pick("login")}><Icon name="key" size={16} className="relative" /><span className="relative">{t("settings.logins.add")}</span></button>
          <button type="button" role="menuitem" aria-label={t("settings.logins.onePassword.title")} className={item} onClick={() => pick("onepassword")}><Icon name="vault" size={16} className="relative" /><span className="relative">{t("settings.logins.onePassword.title")}</span></button>
        </div>
      )}
    </div>
  );
}

const NOT_CONNECTED: OnePasswordStatus = { connected: false };

type VaultTab = "all" | "saved" | "secrets" | "onepassword";

function CheckRemove({ label, confirming, disabled, onPress }: { label: string; confirming: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <button type="button" data-vault-remove="" disabled={disabled} onClick={onPress}
      aria-label={confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.removeFor", { label })}
      className={cn("relative inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full px-2.5 text-[13px] leading-[18px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:cursor-default",
        confirming && "bg-danger text-danger-ink hover:bg-danger hover:text-danger-ink")}>
      <SteadyLabel words={[t("settings.secrets.removeConfirm"), t("settings.secrets.remove")]}>{confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.remove")}</SteadyLabel>
    </button>
  );
}

const checkTag = (marked: number | undefined) => marked === undefined ? null : <span className="text-danger" data-vault-needs-check=""> · {t("settings.vault.needsCheck")}</span>;

function RemovalFailureOr({ removals, id, children }: { removals: Removals; id: string; children: ReactNode }) {
  const failed = removals.failed(id);
  return failed ? <span role="alert" className="text-danger">{failed}</span> : children;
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
    <span aria-hidden="true" className={cn("relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border-[0.5px] border-transparent text-[12px] font-medium uppercase text-ink-secondary", !shown && "bg-ink/[0.04]")}>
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
    return <Card subtitle={t("settings.logins.adminOnly")} />;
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
  const words = query.trim().toLowerCase();
  const shown = (tab === "saved" ? saved : tab === "onepassword" ? fromVaults : tab === "secrets" ? [] : logins)
    .filter((login) => !words || `${login.site} ${login.username} ${login.hosts.join(" ")}`.toLowerCase().includes(words));
  const shownSecrets = (tab === "all" || tab === "secrets" ? secrets : []).filter((secret) => !words || secret.label.toLowerCase().includes(words));
  const lists = [loginList, secretList];
  const missing = lists.filter(({ value }) => !value);
  const isWaiting = missing.some(({ failed }) => !failed);
  const isNotRefreshed = missing.length === 0 && lists.some(({ failed }) => failed);
  const nothing = missing.length === 0 && logins.length + secrets.length === 0;
  const askAgain = () => { for (const list of lists) if (list.failed) void list.askAgain(); };
  const secretHint = (secret: SavedSecretSummary) => [botNames(secret.bots),
    secret.lastUsedAt ? t("settings.logins.used", { when: localizedRelativeTime(secret.lastUsedAt, activeLocale()) }) : t("settings.logins.neverUsed")].join(" · ");

  return (
    <>
      <section data-settings-block="logins" aria-label={t("settings.section.logins")} className="flex scroll-mt-4 flex-col gap-4">
        <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label={t("settings.section.logins")} className="flex min-h-7 flex-wrap items-center gap-1">
            {!isWaiting && tabs.map((entry) => (
              <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id} data-vault-tab={entry.id} onClick={() => setTab(entry.id)}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[13px] leading-[18px] text-ink-secondary hover:text-ink aria-selected:bg-ink/[0.06] aria-selected:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
                {entry.label}<span className="min-w-[1ch] text-ink/[0.56] tabular-nums">{entry.count}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            {!!copyPlaces?.length && !isWaiting && !nothing && (
              <button type="button" {...copySpot} data-vault-copy="" onClick={() => setCopyOpen(true)}
                className="inline-flex h-7 cursor-pointer items-center rounded-full px-2.5 text-[13px] leading-[18px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:cursor-default">
                {t("settings.vault.copyTo")}
              </button>
            )}
            <SearchField value={query} onChange={setQuery} label={t("settings.vault.search")} className="w-[180px] max-w-full max-sm:flex-1" />
          </div>
        </div>
        {nothing ? <EmptyNote tako={{ look: "shades" }} title={t("settings.docs.vault.empty")}>{t("settings.docs.vault.emptyBody")}</EmptyNote> : <>
          <div data-settings-rows="" className={SIMPLE_CARD}>
            {isWaiting ? <div aria-busy="true" className={cn(rowCls, "min-h-12")} /> : <>
              {missing.length > 0 && <ItemRow title={t(loginList.value ? "settings.secrets.loadError" : "settings.logins.loadError")}><button type="button" className={pillCls} onClick={askAgain}>{t("common.tryAgain")}</button></ItemRow>}
              {missing.length === 0 && shown.length + shownSecrets.length === 0 && <NoteRow>{words ? t("settings.vault.noMatch") : t("settings.vault.noneHere")}</NoteRow>}
              {!!shown.length && (
                <ul className="flex flex-col" data-logins-list>
                  {shown.map((login) => {
                    const details = [t(SOURCE_KEYS[login.source]), botNames(login.bots),
                      login.lastUsedAt ? t("settings.logins.used", { when: localizedRelativeTime(login.lastUsedAt, activeLocale()) }) : t("settings.logins.neverUsed")].join(" · ");
                    const hosts = signInHostsLine(login);
                    const title = <span dir="ltr">{login.site}{login.hasTotp && <span className="font-normal text-ink-secondary"> · {t("settings.logins.twoFactor")}</span>}</span>;
                    const hint = <RemovalFailureOr removals={loginRemovals} id={login.id}><span dir="auto">{login.username || t("settings.logins.noUsername")}{hosts && <span data-login-hosts> · {hosts}</span>}{checkTag(login.needsCheck)}</span></RemovalFailureOr>;
                    return (
                      <OpenRow as="li" key={login.id} data-login-row={login.site} data-login-detail={details} leading={<SiteTile site={login.site} />} title={title} hint={hint} tooltip={details}
                        {...(login.source === "1password" ? {} : { onOpen: () => startEdit(login), disabled: loginRemovals.busy(login.id), label: t("settings.logins.changeFor", { site: login.site }) })}>
                        {login.needsCheck !== undefined && login.source !== "1password" &&
                          <CheckRemove label={login.site} confirming={deleting === login.id && !editing} disabled={loginRemovals.busy(login.id)} onPress={() => { setEditing(null); void removeLogin(login.id); }} />}
                      </OpenRow>
                    );
                  })}
                </ul>
              )}
              {!!shownSecrets.length && (
                <ul className="flex flex-col" data-saved-secrets="">
                  {shownSecrets.map((secret) => (
                    <OpenRow as="li" key={secret.id} data-saved-secret={secret.label} leading={<KeyTile />} title={secret.label} hint={<RemovalFailureOr removals={secretRemovals} id={secret.id}>{secretHint(secret)}{checkTag(secret.needsCheck)}</RemovalFailureOr>} onOpen={() => setOpenSecret(secret)} label={secret.label}>
                      {secret.needsCheck !== undefined && <CheckRemove label={secret.label} confirming={removingSecret === secret.id} disabled={secretRemovals.busy(secret.id)} onPress={() => void removeSecret(secret.id)} />}
                    </OpenRow>
                  ))}
                </ul>
              )}
            </>}
          </div>
          {!isWaiting && <div className="grid px-2 *:[grid-area:1/1]">
            <p data-settings-footnote="" className={cn("m-0 text-[12px] leading-4 text-ink/[0.56]", isNotRefreshed && "invisible")}>{t("settings.vault.footnote")}</p>
            {isNotRefreshed && <div className="px-1.5"><LabelAction onClick={askAgain}>{t("common.notRefreshed")}</LabelAction></div>}
          </div>}
        </>}
      </section>
      <AnimatePresence>{openSecret && <SavedSecretDialog key="saved-secret" secret={openSecret} hint={secretHint(openSecret)} removals={secretRemovals} onClose={() => setOpenSecret(null)} />}</AnimatePresence>
      <AnimatePresence>{adding && <AddLoginDialog bots={bots} onClose={() => setAdding(false)} />}</AnimatePresence>
      <AnimatePresence>{editingLogin && (
        <DialogPane.Provider value={false}>
          <GrokDialog data-panel-modal="login" title={editingLogin.site} description={t("logins.private")} onClose={() => setEditing(null)}>
            <LoginForm username={false} replacing compact submitLabel={t("settings.logins.saveChange")} autoFocus
              onCancel={() => setEditing(null)}
              remove={(
                <button type="button" className={cn(mdSecondaryCls, deleting === editingLogin.id && "bg-danger text-danger-ink enabled:hover:bg-danger")} disabled={loginRemovals.busy(editingLogin.id)}
                  onClick={() => void removeLogin(editingLogin.id)}
                  aria-label={deleting === editingLogin.id ? t("settings.logins.deleteConfirm") : t("settings.logins.deleteFor", { site: editingLogin.site })}>
                  {deleting === editingLogin.id ? t("settings.logins.deleteConfirm") : t("settings.logins.delete")}
                </button>
              )}
              onSubmit={async (fields) => {
                await change(editingLogin.id, { password: fields.password, totp: fields.totp, removeTotp, bots: editBots, ...(editExact === editingLogin.exactHost ? {} : { exactHost: editExact }) });
                setEditing(null);
              }}>
              {editingLogin.hasTotp && <div className="-mx-2.5"><SwitchRow title={t("settings.logins.removeTotp")} checked={removeTotp} onChange={() => setRemoveTotp(!removeTotp)} /></div>}
              <ExactHostChoice checked={editExact} onChange={setEditExact}
                label={t("settings.logins.exactHostFor", { hosts: editingLogin.hosts.join(", "), site: editingLogin.site })} />
              <LoginBotPicker key={editingLogin.id} value={editBots} onChange={setEditBots} bots={bots} />
              {loginRemovals.failed(editingLogin.id) && <p role="alert" className="m-0 px-2.5 text-[12px] leading-4 text-danger">{loginRemovals.failed(editingLogin.id)}</p>}
            </LoginForm>
          </GrokDialog>
        </DialogPane.Provider>
      )}</AnimatePresence>
      <OnePasswordConnection status={onePassword} disabled={!loginList.value} bots={bots} botNames={botNames} openNonce={connectNonce} />
      <AnimatePresence>{copyOpen && (
        <VaultCopyDialog
          places={copyPlaces ?? []}
          logins={saved}
          secrets={secrets}
          onePassword={onePassword.connected}
          onClose={() => setCopyOpen(false)}
        />
      )}</AnimatePresence>
    </>
  );
}

type VaultCopyPlace = { key: string; kind: string; label: string };

function useVaultCopyPlaces(allowed: boolean): VaultCopyPlace[] | null {
  const [places, setPlaces] = useState<VaultCopyPlace[] | null>(null);
  useEffect(() => {
    const bridge = window.takoDesktop?.vaultCopy;
    if (!allowed || !bridge) return;
    let alive = true;
    bridge.places().then((answer) => { if (alive) setPlaces(answer.places); }, () => { if (alive) setPlaces([]); });
    return () => { alive = false; };
  }, [allowed]);
  return places;
}

/** Copy chosen Vault items to another of the person's own places. Values never reach this page: main carries them. */
function VaultCopyDialog({
  places, logins, secrets, onePassword, onClose,
}: {
  places: VaultCopyPlace[];
  logins: LoginSummary[];
  secrets: SavedSecretSummary[];
  onePassword: boolean;
  onClose: () => void;
}) {
  const [dest, setDest] = useState(places[0]!.key);
  const [pickedLogins, setPickedLogins] = useState<ReadonlySet<string>>(() => new Set());
  const [pickedSecrets, setPickedSecrets] = useState<ReadonlySet<string>>(() => new Set());
  const [pickedOnePassword, setPickedOnePassword] = useState(false);
  const [botsThere, setBotsThere] = useState<ReadonlyArray<{ id: string; name: string }>>([]);
  const [forBots, setForBots] = useState<LoginBots>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    const bridge = window.takoDesktop?.vaultCopy;
    if (!bridge) return;
    let alive = true;
    setBotsThere([]);
    setForBots([]);
    bridge.bots(dest).then((answer) => { if (alive) setBotsThere(answer); }, () => {});
    return () => { alive = false; };
  }, [dest]);
  const picked = pickedLogins.size + pickedSecrets.size + (pickedOnePassword ? 1 : 0);
  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id); else next.delete(id);
    return next;
  };

  const run = async () => {
    const bridge = window.takoDesktop?.vaultCopy;
    if (!bridge || !picked) return;
    setBusy(true);
    setError(null);
    try {
      const result = await bridge.run({
        dest,
        logins: [...pickedLogins],
        secrets: [...pickedSecrets],
        secretLabels: secrets.filter((secret) => pickedSecrets.has(secret.id)).map((secret) => secret.label),
        onePassword: pickedOnePassword,
        bots: forBots,
      });
      const place = places.find((entry) => entry.key === dest)?.label ?? "";
      if (!result.kept.length) setError(result.failed[0]?.error ?? t("settings.vault.copyNone"));
      else if (result.failed.length) setDone(t("settings.vault.copyPartial", { kept: String(result.kept.length), place, failed: String(result.failed.length) }));
      else setDone(t("settings.vault.copyDone", { count: String(result.kept.length), place }));
    } catch (cause) {
      setError(friendlyError(cause, t("settings.vault.copyNone")));
    } finally {
      setBusy(false);
    }
  };

  const row = "flex min-w-0 items-center gap-2 px-2.5 text-[13px] text-ink";
  return (
    <DialogPane.Provider value={false}>
      <GrokDialog data-panel-modal="vault-copy" title={t("settings.vault.copyTitle")} description={t("settings.vault.copyHint")} onClose={onClose}>
        <div className="flex flex-col gap-4" data-vault-copy-dialog="">
          <label className="flex flex-col gap-1.5">
            <span className={fieldLabelCls}>{t("settings.vault.copyWhere")}</span>
            <Select variant="quiet" value={dest} onChange={(event) => setDest(event.target.value)} disabled={busy || !!done} data-vault-copy-dest="">
              {places.map((place) => <option key={place.key} value={place.key}>{place.label}</option>)}
            </Select>
          </label>
          <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" disabled={busy || !!done} data-vault-copy-items="">
            <legend className={cn(fieldLabelCls, "mb-1")}>{t("settings.vault.copyItems")}</legend>
            <div className={cn("flex flex-col gap-1.5", logins.length + secrets.length > 7 && "max-h-56 overflow-y-auto")}>
              {logins.map((login) => (
                <label key={login.id} className={row}>
                  <input type="checkbox" checked={pickedLogins.has(login.id)} onChange={(event) => setPickedLogins(toggle(pickedLogins, login.id, event.target.checked))} />
                  <span className="min-w-0 truncate" dir="ltr">{login.site}</span>
                  <span className="min-w-0 truncate text-ink-secondary" dir="auto">{login.username || t("settings.logins.noUsername")}</span>
                </label>
              ))}
              {secrets.map((secret) => (
                <label key={secret.id} className={row}>
                  <input type="checkbox" checked={pickedSecrets.has(secret.id)} onChange={(event) => setPickedSecrets(toggle(pickedSecrets, secret.id, event.target.checked))} />
                  <span className="min-w-0 truncate">{secret.label}</span>
                </label>
              ))}
              {onePassword && (
                <label className={row}>
                  <input type="checkbox" checked={pickedOnePassword} onChange={(event) => setPickedOnePassword(event.target.checked)} />
                  <span>{t("settings.vault.copyOnePassword")}</span>
                </label>
              )}
            </div>
          </fieldset>
          {botsThere.length > 0 && <div className="px-2.5"><LoginBotPicker value={forBots} onChange={setForBots} bots={botsThere} disabled={busy || !!done} /></div>}
          {error && <p role="alert" className="m-0 px-2.5 text-[12px] leading-4 text-danger">{error}</p>}
          {done && <p role="status" className="m-0 px-2.5 text-[12px] leading-4 text-ink-secondary" data-vault-copy-done="">{done}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={mdSecondaryCls} onClick={onClose}>{done ? t("common.done") : t("common.cancel")}</button>
            {!done && (
              <button type="button" className={mdPrimaryCls} disabled={busy || !picked} data-vault-copy-run="" onClick={() => void run()}>
                {busy ? <><Loader2 size={13} className="animate-spin" />{t("settings.vault.copying")}</> : error ? t("common.tryAgain") : t("settings.vault.copyAction")}
              </button>
            )}
          </div>
        </div>
      </GrokDialog>
    </DialogPane.Provider>
  );
}

function signInHostsLine(login: LoginSummary): string | null {
  if (login.exactHost) return t("settings.logins.onlyOn", { hosts: login.hosts.join(", ") });
  const elsewhere = login.hosts.filter((host) => host !== login.site);
  return elsewhere.length ? t("settings.logins.signsInOn", { hosts: elsewhere.join(", ") }) : null;
}

function VaultAccess({ vault, bots, botNames, disabled }: {
  vault: OnePasswordVault;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
  disabled: boolean;
}) {
  const { grant } = useOnePasswordSaves();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<LoginBots>(vault.bots);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try { await grant(vault.id, value); setEditing(false); }
    catch (cause) { setError(friendlyError(cause, t("settings.logins.onePassword.error"))); }
    finally { setBusy(false); }
  };
  return (
    <li className="flex flex-col" data-vault={vault.title}>
      <NavRow title={vault.title} hint={t(vault.items === 1 ? "settings.logins.onePassword.vaultUse.one" : "settings.logins.onePassword.vaultUse", { count: String(vault.items), who: botNames(vault.bots) })}
        disabled={disabled || busy} aria-expanded={editing} aria-label={t("settings.logins.onePassword.changeVault", { vault: vault.title })}
        onClick={() => { setValue(vault.bots); setEditing(!editing); }} />
      {editing && (
        <div className="flex flex-col gap-2 px-2 pb-2 pt-1">
          <LoginBotPicker value={value} onChange={setValue} bots={bots} disabled={busy} />
          {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="ui-button" disabled={busy} onClick={() => setEditing(false)}>{t("logins.cancel")}</button>
            <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => void save()}>{t("settings.logins.saveChange")}</button>
          </div>
        </div>
      )}
    </li>
  );
}

function OnePasswordConnection({ status, disabled, bots, botNames, openNonce }: {
  openNonce: number;
  status: OnePasswordStatus;
  disabled: boolean;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
}) {
  const { connect, refresh, disconnect } = useOnePasswordSaves();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"connect" | "refresh" | "disconnect" | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seenNonce, setSeenNonce] = useState(openNonce);
  if (openNonce !== seenNonce) { setSeenNonce(openNonce); setToken(""); setError(null); setConnecting(true); }
  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try { await work(); if (kind === "connect") { setToken(""); setConnecting(false); } }
    catch (cause) { setError(friendlyError(cause, t("settings.logins.onePassword.error"))); }
    finally { setBusy(null); }
  };
  const askToDisconnect = async () => {
    const sure = await askConfirm({
      title: t("settings.logins.onePassword.disconnectTitle"),
      body: t("settings.logins.onePassword.disconnectBody"),
      confirmLabel: t("settings.logins.onePassword.disconnect"),
    });
    if (sure) await run("disconnect", disconnect);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (token.trim()) void run("connect", () => connect(token));
  };
  const tokenDialog = <AnimatePresence>{connecting && (
    <DialogPane.Provider value={false}>
      <GrokDialog data-panel-modal="onepassword" title={t("settings.logins.onePassword.title")} description={t("settings.w6c.logins.onePasswordGuide")} onClose={() => setConnecting(false)}>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          <input name="onePasswordToken" type="password" autoComplete="off" spellCheck={false} maxLength={8192} value={token} data-autofocus
            onChange={(event) => setToken(event.target.value)} disabled={disabled || busy !== null}
            aria-label={t("settings.logins.onePassword.token")} placeholder={t("settings.logins.onePassword.token")}
            className={textFieldCls} />
          {error && <p role="alert" className="m-0 px-2.5 text-[12px] leading-4 text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={mdSecondaryCls} onClick={() => setConnecting(false)}>{t("common.cancel")}</button>
            <button type="submit" className={mdPrimaryCls} disabled={disabled || busy !== null || !token.trim()}>
              {busy === "connect" && <Loader2 size={13} className="animate-spin" />}{t("settings.logins.onePassword.connect")}
            </button>
          </div>
        </form>
      </GrokDialog>
    </DialogPane.Provider>
  )}</AnimatePresence>;
  if (!status.connected) return tokenDialog;
  return (
    <SettingsGroup label={t("settings.logins.onePassword.title")} block="onepassword">
      <section aria-label={t("settings.logins.onePassword.title")} data-onepassword>
        <SettingsRows>
          <ItemRow title={t("settings.logins.onePassword.title")}
            hint={onePasswordSummary(status)} />
          {status.error && <NoteRow tone="danger">{status.error}</NoteRow>}
          {!!status.vaults?.length && (
            <ul className="flex flex-col" aria-label={t("settings.logins.onePassword.vaults")}>
              {status.vaults.map((vault) => <VaultAccess key={vault.id} vault={vault} bots={bots} botNames={botNames} disabled={disabled} />)}
            </ul>
          )}
          <NavRow drill={false} disabled={disabled || busy !== null} title={t("settings.logins.onePassword.refresh")}
            value={busy === "refresh" ? <Loader2 size={13} className="animate-spin" /> : undefined} onClick={() => void run("refresh", refresh)} />
          <NavRow drill={false} disabled={disabled || busy !== null} title={t("settings.logins.onePassword.disconnect")} onClick={() => void askToDisconnect()} />
        </SettingsRows>
        {error && !connecting && <p role="alert" className="mt-2 px-3.5 text-[12px] leading-4 text-danger">{error}</p>}
      </section>
    </SettingsGroup>
  );
}
