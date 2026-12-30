import { useState, type ReactNode } from "react";

import { useAccountPicks, useAppAccountSaves } from "@/state/server-data/connected-apps";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { accountForBotWithoutPick, REPLACED_BY_EMAIL, workingAccountsOldestFirst, type AppListing, type ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import { Button } from "@/components/atoms/Button";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Icon } from "@/components/atoms/icons/Icon";
import { MissingDevicesRow } from "@/components/molecules/MissingDevicesLine";
import { Dropdown } from "@/components/molecules/Dropdown";
import { ConnectWay, type ConnectTarget } from "./AppConnect";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { AccountMark, AccountRow, AddRow } from "./AccountRow";
import { connectsInOneClick, connectsOnlyOnComputer, type AppConnections } from "./use-app-connections";
import type { RemoteAccount, RemoteSignIn } from "./use-remote-apps";
import { formatCount } from "./window-parts";
import { phoneApp } from "@/lib/store-app";

interface Choice { id: string; name: string }

function useBotAccounts(slug: string, accounts: readonly Choice[], bots: readonly Bot[]) {
  const { choices, failed, pickFor, pickForNewBots } = useAccountPicks(slug);
  const usual = accountForBotWithoutPick(accounts, choices.defaults[slug])?.id;
  const holds = (id: string | undefined) => accounts.some((account) => account.id === id);
  const pickOf = (bot: Bot) => choices.bots[bot.id]?.[slug];
  const moveNewBotsTo = (id: string) => pickForNewBots(id, { bots: bots.map((bot) => bot.id), on: usual });
  const nameOf = (id: string) => accounts.find((account) => account.id === id)?.name ?? "";
  return {
    usual, failed, missingDevices: choices.missingDevices,
    usedBy: (bot: Bot) => pickOf(bot) ?? usual,
    unheard: (bot: Bot) => bot.deviceOffline === true && pickOf(bot) === undefined,
    lost: (bot: Bot) => pickOf(bot) !== undefined && !holds(pickOf(bot)),
    anyLost: bots.some((bot) => pickOf(bot) !== undefined && !holds(pickOf(bot))),
    pick: (bot: Bot, id: string) => void pickFor(bot.id, id),
    setForNewBots: (id: string) => void moveNewBotsTo(id),
    keepUsual: () => { if (!choices.defaults[slug] && usual) void moveNewBotsTo(usual); },
    leaving: (id: string) => {
      const next = id === usual ? accounts.find((account) => account.id !== id)?.id : usual;
      const picked = bots.filter((bot) => pickOf(bot) === id);
      if (!next) return t("connectApps.account.leaving.last");
      const moves = id === usual && bots.some((bot) => pickOf(bot) === undefined) ? t("connectApps.account.leaving.usual", { account: nameOf(next) }) : "";
      const asks = picked.length === 1 ? t("connectApps.account.leaving.asks.one", { bots: picked[0]!.name })
        : picked.length ? t("connectApps.account.leaving.asks.many", { count: formatCount(picked.length) }) : "";
      return [moves, asks].filter(Boolean).join(" ");
    },
    afterDisconnect: async (id: string) => {
      const next = accounts.find((account) => account.id !== id)?.id;
      if (id === usual && next) await pickForNewBots(next, { bots: [], on: undefined });
    },
  };
}
type BotAccounts = ReturnType<typeof useBotAccounts>;

function BotAccountRows({ service, accounts, bots, use }: { service: string; accounts: readonly Choice[]; bots: readonly Bot[]; use: BotAccounts }) {
  if (!use.usual || !bots.length || (accounts.length < 2 && !use.anyLost)) return null;
  const options = accounts.map((account) => ({ value: account.id, label: account.name }));
  return (
    <Card label={t("connectApps.botsUse")} data-account-bots="">
      {bots.map((bot) => {
        const lost = use.lost(bot);
        const unheard = use.unheard(bot);
        return (
          <ItemRow key={bot.id} data-account-bot={bot.id} leading={<BotAvatar bot={bot} size={24} animated={false} />} title={bot.name} error={lost && t("connectApps.botsUse.gone")}>
            <Dropdown className="w-40 sm:w-52" value={lost || unheard ? "" : use.usedBy(bot) ?? ""} placeholder={t(unheard ? "settings.devices.offline" : "connectApps.botsUse.pick")} options={options} disabled={bot.deviceOffline} label={t("connectApps.botsUse.aria", { bot: bot.name, service })} onValueChange={(id) => use.pick(bot, id)} />
          </ItemRow>
        );
      })}
      <ItemRow data-account-new-bots="" leading={<span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-hairline text-ink-secondary"><Icon name="plus" size={12} /></span>} title={t("connectApps.botsUse.new")}>
        <Dropdown className="w-40 sm:w-52" value={use.usual} options={options} label={t("connectApps.botsUse.newAria", { service })} onValueChange={use.setForNewBots} />
      </ItemRow>
      {use.missingDevices?.length ? <MissingDevicesRow devices={use.missingDevices} /> : null}
    </Card>
  );
}

function AccountsCard({ children, use }: { children: ReactNode; use: BotAccounts }) {
  return (
    <Card label={t("connectApps.accounts")} data-accounts="">
      {children}
      {use.failed && <NoteRow tone="danger">{use.failed}</NoteRow>}
    </Card>
  );
}

export function ListAccounts({ listing, accounts, bots, connections, onGone }: { listing: AppListing; accounts: ConnectedAccount[]; bots: Bot[]; connections: AppConnections; onGone: (tip: string) => void }) {
  const service = listing.label;
  const replaced = REPLACED_BY_EMAIL.has(listing.id);
  const { disconnect } = useAppAccountSaves();
  const [target, setTarget] = useState<ConnectTarget | null>(null);
  const named = workingAccountsOldestFirst(accounts).map((account) => ({ id: account.id, name: account.label }));
  const use = useBotAccounts(listing.id, named, bots);
  const flow = connections.flow?.request.app === listing.id && connections.flow.step !== "connected" ? connections.flow : null;
  const addWay = phoneApp() ? "sign-in" : accounts.at(-1)?.way ?? "sign-in";
  const wayOf = ({ replaces }: ConnectTarget) => replaces?.way ?? addWay;
  const start = (next: ConnectTarget) => {
    if (wayOf(next) === "sign-in" && connectsInOneClick(listing)) {
      connections.signIn({ app: listing.id, ...(next.label ? { label: next.label } : {}), ...(next.replaces ? { replaces: next.replaces.id } : {}) });
    } else setTarget(next);
  };
  const again = accounts.find((account) => account.id === flow?.request.replaces);
  const running: ConnectTarget | null = target ?? (flow ? { label: flow.request.label, replaces: again } : null);
  const stop = () => { setTarget(null); if (flow) connections.cancel(); };
  const connecting = (mark: ReactNode) => running && <ConnectWay listing={listing} way={flow ? "sign-in" : wayOf(running)} target={running} connections={connections} mark={mark} onDone={stop} />;
  const tipOf = (account: ConnectedAccount) => t(account.way === "key" ? "connectApps.account.leaving.key" : "connectApps.account.leaving.signIn", { name: service });

  return (
    <>
      <AccountsCard use={use}>
        {accounts.map((account) => running?.replaces?.id === account.id
          ? <div key={account.id} data-account={account.id} className="contents">{connecting(<AccountMark />)}</div>
          : (
            <AccountRow key={account.id} data-account={account.id} name={account.label} busy={flow?.step === "opening"}
              hint={account.needsReconnect ? t("connectApps.account.ranOut") : account.identity !== account.label ? account.identity : undefined} warns={account.needsReconnect}
              leaving={account.needsReconnect ? "" : use.leaving(account.id)} tip={tipOf(account)}
              disconnectLabel={t("connectors.disconnectAria", { account: account.label, service })}
              onDisconnect={() => disconnect(account.id).then(() => { onGone(tipOf(account)); return use.afterDisconnect(account.id); })}>
              {account.needsReconnect && !replaced && <Button size="row" data-again="" aria-label={t("connectApps.signInAgain.account", { service, account: account.label })} onClick={() => start({ replaces: account })}>{t("connectApps.signInAgain")}</Button>}
            </AccountRow>
          ))}
        {running && !running.replaces ? connecting(<AccountMark add />)
          : !replaced && !connectsOnlyOnComputer(listing) && <AddRow name={t("tokenApps.addAnother")} hint={t("connectApps.addAccount.hint")} inputLabel={t("connectors.aliasAriaAnother", { service })} busy={flow !== null} onAdd={(label) => start({ label })} />}
      </AccountsCard>
      <BotAccountRows service={service} accounts={named} bots={bots} use={use} />
    </>
  );
}

export function WaitingRow({ name, mark, onCancel, ...rest }: { name: string; mark?: ReactNode; onCancel: () => void } & Record<`data-${string}`, string | undefined>) {
  return (
    <ItemRow wholeLine leading={mark} title={t("connectApps.signIn.waitingFor", { name })} hint={<span role="status">{t("connectApps.signIn.finishHere")}</span>} {...rest}>
      <Button size="row" className="min-w-[124px]" onClick={onCancel}>{t("common.cancel")}</Button>
    </ItemRow>
  );
}

export function RemoteAccounts({ appId, name, accounts, bots, signIn, onReconnect, onAdd, onCancel, onDisconnect, onGone }: {
  appId: string;
  name: string;
  accounts: RemoteAccount[];
  bots: Bot[];
  signIn: RemoteSignIn | undefined;
  onReconnect: (server: string) => void;
  onAdd: (account: string) => void;
  onCancel: () => void;
  onDisconnect: (server: string) => Promise<unknown>;
  onGone: (tip: string) => void;
}) {
  const slug = `mcp-${appId}`;
  const busy = signIn !== undefined;
  const tip = t("connectApps.account.leaving.server", { name });
  const shown = accounts.filter((account) => account.signedIn || account.stale)
    .map((account, index) => ({ ...account, title: account.account || (index === 0 ? name : `${t("connectApps.account.word")} ${index + 1}`) }));
  const named = shown.filter((account) => account.signedIn).map((account) => ({ id: account.name, name: account.title }));
  const use = useBotAccounts(slug, named, bots);
  const redoing = shown.find((account) => account.name === signIn?.againTo)?.name;
  return (
    <>
      <AccountsCard use={use}>
        {shown.map((account) => account.name === redoing ? <WaitingRow key={account.name} name={name} mark={<AccountMark />} onCancel={onCancel} data-remote-account={account.name} /> : (
          <AccountRow key={account.name} data-remote-account={account.name} name={account.title} busy={busy}
            hint={account.stale ? t("connectApps.account.ranOut") : undefined} warns={account.stale}
            leaving={account.stale ? "" : use.leaving(account.name)} tip={tip} disconnectLabel={t("connectors.disconnectAria", { account: account.title, service: name })}
            onDisconnect={() => onDisconnect(account.name).then(() => { onGone(tip); return use.afterDisconnect(account.name); })}>
            {account.stale && <Button size="row" data-again="" disabled={busy} aria-label={t("connectApps.signInAgain.account", { service: name, account: account.title })} onClick={() => onReconnect(account.name)}>{t("connectApps.signInAgain")}</Button>}
          </AccountRow>
        ))}
        {busy && !redoing ? <WaitingRow name={name} mark={<AccountMark add />} onCancel={onCancel} />
          : <AddRow name={t("tokenApps.addAnother")} hint={t("connectApps.addAccount.hint")} inputLabel={t("connectors.aliasAriaAnother", { service: name })} maxLength={64} busy={busy} onAdd={(label) => { use.keepUsual(); onAdd(label); }} />}
      </AccountsCard>
      <BotAccountRows service={name} accounts={named} bots={bots} use={use} />
    </>
  );
}
