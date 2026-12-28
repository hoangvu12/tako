import { Fragment, useState, type ReactNode } from "react";

import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import type { LocaleKey } from "@/locales";
import { tokenApp } from "../../../../../../packages/shared/app-tokens";
import { REPLACED_BY_EMAIL } from "../../../../../../packages/shared/connected-apps";
import { AppAbilities } from "./AppAbilities";
import { ListAccounts, RemoteAccounts, WaitingRow } from "./AppAccounts";
import { ConnectWay } from "./AppConnect";
import { AppTile } from "./AppRow";
import type { AppEntry } from "./catalog";
import { botsUsingService } from "./connector-helpers";
import { AccountRow } from "./AccountRow";
import { EMAIL, GMAIL } from "./native-entries";
import { connectsInOneClick } from "./use-app-connections";
import type { Apps, WayKey } from "./use-apps";
import { UnderTheCard } from "./window-parts";
import { FoldRow } from "@/components/molecules/Fold";
import { ItemRow } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { Button } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";

type ListWay = "sign-in" | "key" | "none";
const isListWay = (key: WayKey): key is ListWay => key === "sign-in" || key === "key" || key === "none";
const asSentence = (text: string) => !text || /[.!?。！？…]$/u.test(text) ? text : `${text}.`;

function aboutOf(entry: AppEntry, accounts: number): string {
  const more = entry.id === EMAIL ? t("connectApps.email.findsServer") : accounts > 1 ? t("connectApps.account.each") : "";
  return [asSentence(entry.description), more].filter(Boolean).join(" ");
}

function RemoteConnect({ entry, apps }: { entry: AppEntry; apps: Apps }) {
  const { remote } = apps;
  const vendor = apps.vendorOf(entry)!;
  const { id, auth } = vendor;
  const name = entry.label;
  const [connect, retry] = [t("connectors.action.connect"), t("connectApps.retry")];
  if (remote.busy[id]) return <WaitingRow data-way="remote" name={name} onCancel={() => remote.cancel(id)} />;
  return (
    <ItemRow data-sign-in-row="" data-way="remote" title={auth === "none" ? t("connectApps.connectApp", { name }) : t("connectApps.way.server", { name })} hint={t(auth === "none" ? "connectApps.remote.open" : "connectApps.remote.note", { name })}>
      <Button look="primary" size="row" className="min-w-[124px]" disabled={remote.connection(id) === "unknown"} aria-label={t("connectApps.connectAria", { name })} onClick={() => void remote.connect(vendor)}><SteadyLabel words={[connect, retry]}>{remote.stalled[id] ? retry : connect}</SteadyLabel></Button>
    </ItemRow>
  );
}

export interface OwnCardHow { tokenFirst: boolean; say: (result: string | null) => void }

export function AppPage({ entry, apps, compact, unreadCard, ownBotsOnly, ownCard, onOpen }: {
  entry: AppEntry;
  apps: Apps;
  compact: boolean;
  unreadCard: ReactNode;
  ownBotsOnly: boolean;
  ownCard: (entry: AppEntry, how: OwnCardHow) => ReactNode;
  onOpen: (id: string) => void;
}) {
  const { state } = useStore();
  const { connections, remote, tokens } = apps;
  const [picked, setPicked] = useState<WayKey | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [tokenFirst, setTokenFirst] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const listing = apps.listingOf(entry);
  const vendor = apps.vendorOf(entry);
  const accounts = listing ? connections.accountsOf(listing.id) : [];
  const vendorAccounts = vendor ? remote.accounts(vendor.id).filter((account) => account.signedIn || account.stale) : [];
  const flow = listing && connections.flow?.request.app === listing.id && connections.flow.step !== "connected" ? connections.flow : null;
  const tokenAccounts = entry.kind === "token" ? tokens.accounts(entry.id) : [];
  const working = [...accounts, ...tokenAccounts].filter((account) => !account.needsReconnect).length + vendorAccounts.filter((account) => account.signedIn).length;
  const ranOut = accounts.length > 0 && working === 0;
  const [workingBefore, setWorkingBefore] = useState(working);
  if (working !== workingBefore) {
    setWorkingBefore(working);
    if (working > workingBefore) setResult(null);
  }
  const ways = apps.waysOf(entry);
  const offline = connections.state === "home-offline";
  const unread = (!flow || flow.step === "failed") && ways[0] !== "none" && (offline || (connections.state === "failed" && listing !== undefined));
  const showable = (key: WayKey) => apps.wayInUse(entry, key) && !(offline && isListWay(key));
  const main = ways.filter((key, index) => unread ? showable(key) : index === 0 || apps.wayInUse(entry, key));
  const others = unread ? [] : ways.filter((key) => !main.includes(key));
  const listWay = main.find(isListWay);
  const spec = entry.kind === "token" ? tokenApp(entry.id) : undefined;
  const twoOwnWays = !unread && !phoneApp() && spec !== undefined && spec.fields.length > 0 && !listing && apps.signsInItself(entry);

  const signingIn = !listWay && flow !== null;
  const waysShown = unfolded || signingIn;
  const signInLabel = t("tokenApps.signIn", { name: entry.label });
  const labelOf = (key: WayKey): string => {
    if (key === "sign-in") return signInLabel;
    if (key === "key") return t("connectApps.way.key");
    if (key === "none") return t("connectors.action.included");
    const own: LocaleKey = entry.kind === "logins" ? "connectApps.way.vault" : spec && !apps.signsInItself(entry) ? "connectApps.way.token" : spec && !entry.ownCardInOneClick ? "connectApps.way.device"
      : entry.id === GMAIL ? "connectApps.way.appPassword" : "connectApps.way.builtIn";
    return t(own);
  };
  const other = (key: WayKey) => {
    if (key === "remote") return <RemoteConnect key={key} entry={entry} apps={apps} />;
    if (listing && key === "sign-in" && connectsInOneClick(listing)) return <div key={key} data-way={key} className="contents"><ConnectWay listing={listing} way={key} connections={connections} /></div>;
    const open = picked === key;
    return (
      <div key={key} data-way={key} className="contents">
        <ItemRow title={labelOf(key)}>
          {!open && <Button size="row" aria-label={`${t("connectors.action.connect")}, ${labelOf(key)}`} onClick={() => setPicked(key)}>{t("connectors.action.connect")}</Button>}
        </ItemRow>
        {open && listing && isListWay(key) && <ConnectWay listing={listing} way={key} connections={connections} onDone={() => setPicked(null)} />}
      </div>
    );
  };
  const how: OwnCardHow = { tokenFirst, say: setResult };
  const device = useOtherDevice()?.id;
  const nearBots = ownBotsOnly ? state.bots.filter((bot) => bot.device?.id === device) : state.bots;
  const bots = (service: string) => botsUsingService(nearBots, state.instances, service);
  const usedBy = listing && connections.isConnected(listing.id) ? bots(listing.id).map((bot) => bot.name) : [];

  return (
    <PanelSections data-app-page={entry.id} className="gap-6 px-6 pt-[18px] pb-6 max-sm:px-4 max-sm:pt-2">
      <header className="flex items-center gap-3.5 px-(--group-words-x,14px)">
        <AppTile entry={entry} size={compact ? 40 : 44} />
        <div className="min-w-0">
          <h2 className="m-0 truncate text-title font-semibold leading-6 text-ink">{entry.label}</h2>
          <p className="m-0 text-pretty wrap-anywhere text-label text-ink-secondary max-sm:text-body">{aboutOf(entry, accounts.length)}</p>
        </div>
      </header>
      {unread && unreadCard}
      {REPLACED_BY_EMAIL.has(entry.id) && (
        <Card>
          <ItemRow title={t("connectApps.replaced")} hint={t(ranOut ? "connectApps.replaced.hint.ranOut" : "connectApps.replaced.hint")}>
            <Button look="primary" size="row" onClick={() => onOpen(EMAIL)}>{t("connectApps.replaced.open")}</Button>
          </ItemRow>
        </Card>
      )}
      {main.map((key) => {
        if (key === "own") return <Fragment key={key}>{ownCard(entry, how)}</Fragment>;
        if (key === "remote") {
          return vendor && vendorAccounts.length > 0 && vendor.auth !== "none"
            ? <RemoteAccounts key={key} appId={vendor.id} name={entry.label} accounts={vendorAccounts} bots={nearBots.filter((bot) => !bot.hidden)} signIn={remote.busy[vendor.id]}
              onReconnect={(server) => void remote.connect(vendor, { server })} onAdd={(account) => void remote.connect(vendor, { account })}
              onCancel={() => remote.cancel(vendor.id)} onDisconnect={remote.disconnect} onGone={setResult} />
            : vendorAccounts.length > 0 ? (
              <Card key={key} label={t("connectApps.accounts")}>
                {vendorAccounts.map(({ name: server }) => (
                  <AccountRow key={server} data-remote-account={server} name={t("apps.connected")} leaving={t("connectApps.account.leaving.last")}
                    disconnectLabel={t("tokenApps.disconnect", { name: entry.label })} onDisconnect={() => remote.disconnect(server)} />
                ))}
              </Card>
            )
              : <Card key={key}><RemoteConnect entry={entry} apps={apps} /></Card>;
        }
        if (key !== listWay || !listing) return null;
        return accounts.length > 0 ? <ListAccounts key={key} listing={listing} accounts={accounts} bots={bots(listing.id)} connections={connections} onGone={setResult} />
          : <Card key={key} data-connect=""><ConnectWay listing={listing} way={key} connections={connections} /></Card>;
      })}
      {result && <UnderTheCard role="status" data-result="">{result}</UnderTheCard>}
      {(listing || entry.id === EMAIL) && <AppAbilities app={listing?.id ?? entry.id} name={entry.label} count={listing?.actions} />}
      {(others.length > 0 || twoOwnWays) && (
        <Card data-other-ways="" className="-mt-3"><FoldRow title={t("connectApps.otherWays")} open={waysShown} onToggle={() => setUnfolded(!waysShown)}>
          {others.map(other)}
          {twoOwnWays && (
            <div data-way="token" className="contents">
              <ItemRow title={tokenFirst ? signInLabel : t("connectApps.way.token")}>
                <Button size="row" aria-label={`${t("connectors.action.connect")}, ${tokenFirst ? signInLabel : t("connectApps.way.token")}`} disabled={tokens.device?.app === spec?.id} onClick={() => setTokenFirst(!tokenFirst)}>{t("connectors.action.connect")}</Button>
              </ItemRow>
            </div>
          )}
        </FoldRow></Card>
      )}
      {picked === "own" && others.includes("own") && ownCard(entry, how)}
      <Facts website={entry.website} usedBy={usedBy} />
    </PanelSections>
  );
}

function Facts({ website, usedBy }: { website?: string; usedBy: string[] }) {
  if (!website && !usedBy.length) return null;
  return (
    <UnderTheCard data-app-facts="">
      {[website && `${t("connectApps.info.website")} ${website}`, usedBy.length > 0 && `${t("connectApps.info.usedBy")} ${usedBy.join(", ")}`].filter(Boolean).join(" \u00b7 ")}
    </UnderTheCard>
  );
}
