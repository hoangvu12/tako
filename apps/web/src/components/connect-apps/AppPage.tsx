import { useEffect, useId, useState, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import type { AppListing, ConnectedAccount } from "../../../../../packages/shared/connected-apps";
import { Icon } from "../Icon";
import { MissingDevicesLine } from "../MissingDevicesLine";
import { Select } from "../Select";
import { AppAbilities } from "./AppAbilities";
import { AppAccounts, type AppBot } from "./AppAccounts";
import { AppConnect, type ConnectTarget } from "./AppConnect";
import { AppTile, ConnectedMark, RowPill, type RowAction } from "./AppRow";
import { useAccountChoices } from "./account-choices";
import type { AppEntry, Connection } from "./catalog";
import { ConnectBlock } from "./ConnectBlock";
import type { Primary } from "./PrimaryButton";
import { signInWay, type AppConnections } from "./use-app-connections";
import type { RemoteAccount } from "./use-remote-apps";

/** `own`: the card this app has in Tako itself. `token`: that card's second way. `remote`: the vendor's own server. The rest
 * are the app list's ways. */
export type WayKey = "own" | "token" | "remote" | "sign-in" | "key" | "none";

export interface Way {
  key: WayKey;
  label: string;
  connected: boolean;
  action?: Extract<RowAction, { kind: "button" }>;
}

export interface AppPageModel {
  entry: AppEntry;
  listing?: AppListing;
  /** Every way in, the page's main one first. */
  ways: Way[];
  connection: Connection;
  connections: AppConnections;
  usedBy: string[];
  /** The bots that may use this app, for picking which of its accounts each one uses. */
  bots: AppBot[];
  /** A vendor's own MCP server: connect signs in there, managing it is the MCP servers page. */
  remote?: {
    open: boolean; busy: boolean; stalled?: boolean; onConnect: () => void; onCancel: () => void; onManage: () => void;
    /** Its directory id, the slug its account picks are kept under (`mcp-<id>`). */
    appId?: string;
    /** Each entry signed in to the app, one per account of the person's. */
    accounts?: RemoteAccount[];
    bots?: AppBot[];
    onReconnect?: (server: string) => void;
    onAddAccount?: (account: string) => void;
  };
}

type ListWay = "sign-in" | "key" | "none";
const isListWay = (key: WayKey | undefined): key is ListWay => key === "sign-in" || key === "key" || key === "none";

function remotePrimary(remote: NonNullable<AppPageModel["remote"]>, connection: Connection): Primary {
  const stale = connection === "connected" ? undefined : remote.accounts?.find((account) => account.stale);
  if (stale && remote.onReconnect) {
    return { label: t("connectors.action.reconnect"), busy: remote.busy, onClick: () => remote.onReconnect!(stale.name), onCancel: remote.onCancel };
  }
  if (remote.accounts?.some((account) => account.signedIn)) return { label: t("connectApps.remote.manage"), quiet: true, onClick: remote.onManage };
  return { label: t(remote.stalled ? "connectors.action.retry" : "connectors.action.connect"), busy: remote.busy, disabled: connection === "unknown", onClick: remote.onConnect, onCancel: remote.onCancel };
}

/** Everything the app list connects for one app: the accounts, and the way in the person is on. */
function ListApp({ listing, lead, picked, onPicked, model }: {
  listing: AppListing;
  /** The page's main way, when it is one of the list's. */
  lead: ListWay | null;
  picked: { way: ListWay; target: ConnectTarget } | null;
  onPicked: (next: { way: ListWay; target: ConnectTarget } | null) => void;
  model: AppPageModel;
}) {
  const { connections } = model;
  const phase = connections.phaseOf(listing);
  const accounts = connections.accountsOf(listing.id);
  const running = connections.flow?.request.app === listing.id && connections.flow.step !== "connected" ? connections.flow : null;
  const open = (way: ListWay, target: ConnectTarget) => {
    if (way === "sign-in" && signInWay(listing)?.fields.length === 0) {
      onPicked(null);
      connections.signIn({ app: listing.id, ...(target.label ? { label: target.label } : {}), ...(target.replaces ? { replaces: target.replaces.id } : {}) });
      return;
    }
    onPicked({ way, target });
  };
  const again = accounts.find((account) => account.id === running?.request.replaces);
  const step = picked ?? (running ? { way: "sign-in" as const, target: { ...(running.request.label ? { label: running.request.label } : {}), ...(again ? { replaces: again } : {}) } }
    : phase.kind === "unchecked" ? null
      : lead && !accounts.length ? { way: lead, target: {} } : null);
  const addWay: ListWay = accounts.at(-1)?.way ?? "sign-in";

  return (
    <>
      {phase.kind === "unchecked" && !running && (
        <p className="ca-notice" role="alert">
          {t(connections.state === "home-offline" ? "connectApps.homeOffline" : "connectApps.unchecked")}{" "}
          <button type="button" className="ca-link" onClick={connections.reload}>{t("connectApps.retry")}</button>
        </p>
      )}
      {step && (
        <AppConnect key={`${step.way}:${step.target.replaces?.id ?? step.target.label ?? ""}`} listing={listing} way={step.way} phase={phase} target={step.target}
          connections={connections} onDone={picked ? () => onPicked(null) : undefined} />
      )}
      {accounts.length > 0 && (
        <AppAccounts listing={listing} accounts={accounts} bots={model.bots} busy={phase.kind === "opening"}
          onReconnect={(account: ConnectedAccount) => open(account.way, { replaces: account })} onAdd={(label) => open(addWay, { label })} />
      )}
    </>
  );
}

/** One app's page, top down: its tile, name and what it does, then the one way to connect, its accounts, what it can do, the
 * other ways folded behind one toggle, and a quiet line of facts. */
export function AppPage({ model }: { model: AppPageModel }) {
  const { entry, listing, connections, remote } = model;
  const [picked, setPicked] = useState<{ way: ListWay; target: ConnectTarget } | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const [leadWay, ...others] = model.ways;
  const lead = leadWay?.key;
  const listLeads = isListWay(lead);
  const listInOthers = listing !== undefined && !listLeads;
  const listActive = listInOthers && (picked !== null || connections.accountsOf(listing.id).length > 0
    || (connections.flow?.request.app === listing.id && connections.flow.step !== "connected"));
  const othersBusy = listActive || others.some((way) => way.connected || way.action?.busy === true || way.action?.pending === true);
  useEffect(() => { setOthersOpen(false); setPicked(null); }, [entry.id]);
  useEffect(() => { if (othersBusy) setOthersOpen(true); }, [othersBusy, entry.id]);

  const rows = others.map((way): Way => {
    const key = way.key;
    if (!listing || !isListWay(key) || key === "none") return way;
    const oneClick = key === "sign-in" && signInWay(listing)?.fields.length === 0;
    return { ...way, action: { kind: "button", label: t("connectors.action.connect"), onClick: () => {
      if (oneClick) { setPicked(null); connections.signIn({ app: listing.id }); }
      else setPicked({ way: key, target: {} });
    } } };
  });
  const list = listing && <ListApp listing={listing} lead={listLeads ? lead : null} picked={picked} onPicked={setPicked} model={model} />;
  const remoteBlock = remote && (
    <>
      {lead === "remote" && <ConnectBlock note={t(remote.open ? "connectApps.remote.open" : "connectApps.remote.note", { name: entry.label })} primary={remotePrimary(remote, model.connection)} />}
      {!remote.open && remote.accounts?.some((account) => account.signedIn || account.stale) && <RemoteAccounts remote={remote} name={entry.label} accounts={remote.accounts} />}
    </>
  );

  return (
    <>
      <div className="ca-detail" data-app-page={entry.id}>
        <header className="ca-detail-header">
          <AppTile entry={entry} size={56} />
          <span className="ca-detail-title">
            <h3 className="ca-detail-name" data-detail-hero-title="">{entry.label}</h3>
            <p className="ca-detail-desc" title={entry.description}>{entry.description}</p>
          </span>
        </header>
        <div className="ca-groups">
          {listLeads && list}
          {lead === "remote" && remoteBlock}
          {listing && lead !== "own" && <AppAbilities listing={listing} />}
        </div>
      </div>
      {others.length > 0 && (
        <OtherWays open={othersOpen} onToggle={() => setOthersOpen(!othersOpen)}>
          <WayRows ways={rows} name={entry.label} />
          {lead !== "remote" && remoteBlock}
          {listInOthers && list}
        </OtherWays>
      )}
      {(entry.kind === "app" || entry.kind === "remote") && <AppFacts facts={appFacts(model)} />}
    </>
  );
}

/** The ways in that are not the page's main one, each with its own button. */
function WayRows({ ways, name }: { ways: Way[]; name: string }) {
  return (
    <div className="ca-card" data-ways="">
      {ways.map((way) => (
        <div key={way.key} className="ca-card-row" data-way={way.key}>
          <span>{way.label}</span>
          {way.connected ? <ConnectedMark /> : way.action && <RowPill action={way.action} name={`${name}, ${way.label}`} />}
        </div>
      ))}
    </div>
  );
}

/** Every other way to connect, folded behind one quiet toggle under the main one. */
function OtherWays({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ca-other-ways" data-other-ways="" data-open={open ? "" : undefined}>
      <button type="button" className="ca-other-toggle" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span>{t("connectApps.otherWays")}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      {open && <div id={id} className="ca-other-body">{children}</div>}
    </section>
  );
}

/** A vendor server's accounts: each entry by the account it signs in as, a quiet mark on one to sign in to again, Add
 * another account, and with more than one working, which one each bot uses. */
export function RemoteAccounts({ remote, name, accounts }: { remote: NonNullable<AppPageModel["remote"]>; name: string; accounts: RemoteAccount[] }) {
  const { choices, choose } = useAccountChoices();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [failed, setFailed] = useState(false);
  const slug = `mcp-${remote.appId ?? ""}`;
  const shown = accounts.filter((account) => account.signedIn || account.stale);
  const working = shown.filter((account) => account.signedIn);
  const titleOf = (account: RemoteAccount, index: number) => account.account || (index === 0 ? name : `${t("connectApps.account.word")} ${index + 1}`);
  const titles = new Map(shown.map((account, index) => [account.name, titleOf(account, index)]));
  const usual = working.find((account) => account.name === choices.defaults[slug]) ?? working[0];
  const pick = (server: string | null, botId?: string) => { setFailed(false); void choose(slug, server, botId).then((ok) => { if (!ok) setFailed(true); }); };
  const add = () => {
    const account = label.trim();
    if (!account || !remote.onAddAccount) return;
    // the one already there stays every bot's account until a bot is given the new one
    if (!choices.defaults[slug] && usual) pick(usual.name);
    remote.onAddAccount(account);
    setAdding(false);
    setLabel("");
  };
  return (
    <>
      <div data-remote-accounts="">
        <h3 className="ca-group-label">{t("connectApps.accounts")}</h3>
        <div className="ca-card">
          {shown.map((account) => {
            const title = titles.get(account.name)!;
            return (
              <div key={account.name} className="ca-card-row" data-remote-account={account.name}>
                <span data-glyph="" aria-hidden="true"><Icon name="person" size={16} /></span>
                <span>
                  {title}
                  {account.stale && <span className="ca-account-tag" data-tone="quiet" data-needs-reconnect="">{t("connectApps.account.needsReconnect")}</span>}
                  {working.length > 1 && usual?.name === account.name && <span className="ca-account-tag" data-tone="quiet">{t("connectApps.account.default")}</span>}
                </span>
                {working.length > 1 && account.signedIn && usual?.name !== account.name && (
                  <button type="button" className="ca-pill" disabled={remote.busy} onClick={() => pick(account.name)}
                    aria-label={t("connectApps.account.makeDefaultAria", { title })}>
                    <span>{t("connectApps.account.makeDefault")}</span>
                  </button>
                )}
                {account.stale && remote.onReconnect && (
                  <button type="button" className="ca-pill" disabled={remote.busy} onClick={() => remote.onReconnect!(account.name)}
                    aria-label={t("connectors.reconnectAria", { account: title, service: name })}>
                    <span>{t("connectors.action.reconnect")}</span>
                  </button>
                )}
              </div>
            );
          })}
          {adding ? (
            <form className="ca-alias" onSubmit={(event) => { event.preventDefault(); add(); }}>
              <input autoFocus value={label} maxLength={64} onChange={(event) => setLabel(event.target.value)}
                placeholder={t("connectors.aliasPlaceholder")} aria-label={t("connectors.aliasAriaAnother", { service: name })} />
              <button type="submit" className="ca-primary" disabled={remote.busy || !label.trim()}><span>{t("connectors.action.continue")}</span></button>
            </form>
          ) : remote.onAddAccount && (
            <div className="ca-card-row">
              <button type="button" className="ca-pill" disabled={remote.busy} onClick={() => setAdding(true)} data-add-account="">
                <span>{t("tokenApps.addAnother")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      {working.length > 1 && (remote.bots?.length ?? 0) > 0 && usual && (
        <div data-account-bots="">
          <h3 className="ca-group-label">{t("connectApps.botsUse")}</h3>
          <div className="ca-card">
            {(remote.bots ?? []).map((bot) => {
              const own = choices.bots[bot.id]?.[slug];
              return (
                <label key={bot.id} className="ca-card-row" data-account-bot={bot.id}>
                  <span>{bot.name}</span>
                  <Select variant="pill" size="sm" className="ml-auto max-w-[220px]" disabled={bot.offline} value={own && working.some((account) => account.name === own) ? own : ""}
                    aria-label={t("connectApps.botsUse.aria", { bot: bot.name, service: name })}
                    onChange={(event) => pick(event.target.value || null, bot.id)}>
                    <option value="">{t("connectApps.botsUse.default", { name: titles.get(usual.name)! })}</option>
                    {working.map((account) => <option key={account.name} value={account.name}>{titles.get(account.name)}</option>)}
                  </Select>
                </label>
              );
            })}
          </div>
          <MissingDevicesLine devices={choices.missingDevices} />
        </div>
      )}
      {failed && <p role="alert" className="ca-notice" data-tone="danger">{t("connectApps.account.choiceFailed")}</p>}
    </>
  );
}

export function appFacts(model: Pick<AppPageModel, "entry" | "usedBy">): Array<[string, string]> {
  const facts: Array<[string, string]> = [];
  if (model.entry.website) facts.push([t("connectApps.info.website"), model.entry.website]);
  if (model.usedBy.length) facts.push([t("connectApps.info.usedBy"), model.usedBy.join(", ")]);
  return facts;
}

/** The facts about an app, as one quiet line at the foot of its page. */
export function AppFacts({ facts }: { facts: Array<[string, string]> }) {
  if (!facts.length) return null;
  return (
    <p className="ca-facts" data-app-facts="">
      {facts.map(([term, value]) => <span key={term} title={value}>{term} <span data-value="">{value}</span></span>)}
    </p>
  );
}
