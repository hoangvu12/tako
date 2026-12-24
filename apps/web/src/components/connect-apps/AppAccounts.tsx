import { useState, type ReactNode } from "react";

import { disconnectAccount } from "@/lib/connected-apps";
import { t } from "@/lib/i18n";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import type { Bot } from "@/state/store";
import type { AppListing, ConnectedAccount } from "../../../../../packages/shared/connected-apps";
import { BotAvatar } from "../Avatar";
import { Icon } from "../Icon";
import { MissingDevicesLine } from "../MissingDevicesLine";
import { SelectPill } from "../ui/SelectPill";
import { defaultAccount, useAccountChoices, workingAccounts } from "./account-choices";
import { ConnectWay, type ConnectTarget } from "./AppConnect";
import { Pill } from "./AppRow";
import { AccountMark, AccountRow, ActionRow, AddRow, Note } from "./detail-kit";
import { connectsInOneClick, connectsOnlyOnComputer, type AppConnections } from "./use-app-connections";
import type { RemoteAccount } from "./use-remote-apps";
import { formatCount, Group } from "./window-parts";
import { phoneApp } from "@/lib/store-app";

interface Choice { id: string; name: string }

function useBotAccounts(slug: string, accounts: readonly Choice[], usualOf: (stored: string | undefined) => string | undefined, bots: readonly Bot[]) {
  const { choices, choose } = useAccountChoices();
  const usual = usualOf(choices.defaults[slug]);
  const [failed, setFailed] = useState(false);
  const pickOf = (bot: Bot) => choices.bots[bot.id]?.[slug];
  const holds = (id: string | undefined) => accounts.some((account) => account.id === id);
  const save = async (steps: Array<[accountId: string | null, botId?: string]>) => {
    setFailed(false);
    for (const [accountId, botId] of steps) {
      if (!(await choose(slug, accountId, botId))) { setFailed(true); return; }
    }
  };
  const nameOf = (id: string) => accounts.find((account) => account.id === id)?.name ?? "";
  return {
    usual, failed, missingDevices: choices.missingDevices,
    usedBy: (bot: Bot) => pickOf(bot) ?? usual,
    unheard: (bot: Bot) => bot.deviceOffline === true && pickOf(bot) === undefined,
    lost: (bot: Bot) => pickOf(bot) !== undefined && !holds(pickOf(bot)),
    anyLost: bots.some((bot) => pickOf(bot) !== undefined && !holds(pickOf(bot))),
    pick: (bot: Bot, id: string) => void save([[id, bot.id]]),
    pinFollowersThenSetDefault: (id: string) => void save([...bots.filter((bot) => !bot.deviceOffline && !pickOf(bot) && usual).map((bot): [string, string] => [usual!, bot.id]), [id]]),
    keepUsual: () => { if (!choices.defaults[slug] && usual) void save([[usual]]); },
    leaving: (id: string) => {
      const next = id === usual ? accounts.find((account) => account.id !== id)?.id : usual;
      const picked = bots.filter((bot) => pickOf(bot) === id);
      if (!next) return t("connectApps.account.leaving.last");
      const account = nameOf(next);
      if (id === usual) return t("connectApps.account.leaving.usual", { account });
      if (picked.length === 1) return t("connectApps.account.leaving.one", { bots: picked[0]!.name, account });
      return picked.length ? t("connectApps.account.leaving.many", { count: formatCount(picked.length), account }) : "";
    },
    moveBotsOff: (id: string) => {
      const next = accounts.find((account) => account.id !== id)?.id;
      return save([...bots.filter((bot) => pickOf(bot) === id).map((bot): [null, string] => [null, bot.id]), ...(id === usual && next ? [[next] as [string]] : [])]);
    },
  };
}
type BotAccounts = ReturnType<typeof useBotAccounts>;

function BotAccountRows({ service, accounts, bots, use }: { service: string; accounts: readonly Choice[]; bots: readonly Bot[]; use: BotAccounts }) {
  if (!use.usual || !bots.length || (accounts.length < 2 && !use.anyLost)) return null;
  const options = accounts.map((account) => ({ value: account.id, label: account.name }));
  return (
    <Group title={t("connectApps.botsUse")} data-account-bots="">
      {bots.map((bot) => {
        const lost = use.lost(bot);
        const unheard = use.unheard(bot);
        return (
          <ActionRow key={bot.id} data-account-bot={bot.id} mark={<span className="ca-face"><BotAvatar bot={bot} size={24} animated={false} /></span>} name={bot.name}
            hint={lost ? t("connectApps.botsUse.gone") : undefined} tone={lost ? "danger" : undefined}>
            <SelectPill value={lost || unheard ? "" : use.usedBy(bot) ?? ""} placeholder={t(unheard ? "settings.devices.offline" : "connectApps.botsUse.pick")} options={options} disabled={bot.deviceOffline} aria-label={t("connectApps.botsUse.aria", { bot: bot.name, service })} onChange={(id) => use.pick(bot, id)} />
          </ActionRow>
        );
      })}
      <ActionRow data-account-new-bots="" mark={<span className="ca-face" data-new="" aria-hidden="true"><Icon name="plus" size={12} /></span>} name={t("connectApps.botsUse.new")}>
        <SelectPill value={use.usual} options={options} aria-label={t("connectApps.botsUse.newAria", { service })} onChange={use.pinFollowersThenSetDefault} />
      </ActionRow>
      <MissingDevicesLine devices={use.missingDevices} />
    </Group>
  );
}

function AccountsCard({ children, use }: { children: ReactNode; use: BotAccounts }) {
  return (
    <Group title={t("connectApps.accounts")} data-accounts="">
      {children}
      {use.failed && <Note tone="danger">{t("connectApps.account.choiceFailed")}</Note>}
    </Group>
  );
}

export function ListAccounts({ listing, accounts, bots, connections, onGone }: { listing: AppListing; accounts: ConnectedAccount[]; bots: Bot[]; connections: AppConnections; onGone: (tip: string) => void }) {
  const service = listing.label;
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const [target, setTarget] = useState<ConnectTarget | null>(null);
  const named = workingAccounts(accounts).map((account) => ({ id: account.id, name: account.label }));
  const use = useBotAccounts(listing.id, named, (stored) => defaultAccount(accounts, stored)?.id, bots);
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
          ? <div key={account.id} data-account={account.id}>{connecting(<AccountMark />)}</div>
          : (
            <AccountRow key={account.id} data-account={account.id} name={account.label} busy={flow?.step === "opening"}
              hint={account.needsReconnect ? t("connectApps.account.ranOut") : account.identity !== account.label ? account.identity : undefined} tone={account.needsReconnect ? "warn" : undefined}
              leaving={account.needsReconnect ? "" : use.leaving(account.id)} tip={tipOf(account)}
              disconnectLabel={t("connectors.disconnectAria", { account: account.label, service })}
              onDisconnect={() => disconnectAccount(account.id, device).then(() => { onGone(tipOf(account)); return use.moveBotsOff(account.id); })}>
              {account.needsReconnect && <Pill label={t("connectApps.signInAgain")} data-again="" aria-label={t("connectApps.signInAgain.account", { service, account: account.label })} onClick={() => start({ replaces: account })} />}
            </AccountRow>
          ))}
        {running && !running.replaces ? connecting(<AccountMark add />)
          : !connectsOnlyOnComputer(listing) && <AddRow name={t("tokenApps.addAnother")} hint={t("connectApps.addAccount.hint")} inputLabel={t("connectors.aliasAriaAnother", { service })} busy={flow !== null} onAdd={(label) => start({ label })} />}
      </AccountsCard>
      <BotAccountRows service={service} accounts={named} bots={bots} use={use} />
    </>
  );
}

export function WaitingRow({ name, mark, onCancel, ...rest }: { name: string; mark?: ReactNode; onCancel: () => void } & Record<`data-${string}`, string | undefined>) {
  return (
    <ActionRow data-sign-in-row="" mark={mark} name={t("connectApps.signIn.waitingFor", { name })} hint={<span role="status">{t("connectApps.signIn.finishHere")}</span>} {...rest}>
      <Pill label={t("common.cancel")} data-wide="" onClick={onCancel} />
    </ActionRow>
  );
}

export function RemoteAccounts({ appId, name, accounts, bots, busy, onReconnect, onAdd, onCancel, onDisconnect, onGone }: {
  appId: string;
  name: string;
  accounts: RemoteAccount[];
  bots: Bot[];
  busy: boolean;
  onReconnect: (server: string) => void;
  onAdd: (account: string) => void;
  onCancel: () => void;
  onDisconnect: (server: string) => Promise<unknown>;
  onGone: (tip: string) => void;
}) {
  const slug = `mcp-${appId}`;
  const [again, setAgain] = useState<string | null>(null);
  const tip = t("connectApps.account.leaving.server", { name });
  const shown = accounts.filter((account) => account.signedIn || account.stale)
    .map((account, index) => ({ ...account, title: account.account || (index === 0 ? name : `${t("connectApps.account.word")} ${index + 1}`) }));
  const named = shown.filter((account) => account.signedIn).map((account) => ({ id: account.name, name: account.title }));
  const use = useBotAccounts(slug, named, (stored) => (named.find((account) => account.id === stored) ?? named[0])?.id, bots);
  const redoing = busy && shown.some((account) => account.name === again) ? again : null;
  return (
    <>
      <AccountsCard use={use}>
        {shown.map((account) => account.name === redoing ? <WaitingRow key={account.name} name={name} mark={<AccountMark />} onCancel={onCancel} data-remote-account={account.name} /> : (
          <AccountRow key={account.name} data-remote-account={account.name} name={account.title} busy={busy}
            hint={account.stale ? t("connectApps.account.ranOut") : undefined} tone={account.stale ? "warn" : undefined}
            leaving={account.stale ? "" : use.leaving(account.name)} tip={tip} disconnectLabel={t("connectors.disconnectAria", { account: account.title, service: name })}
            onDisconnect={() => onDisconnect(account.name).then(() => { onGone(tip); return use.moveBotsOff(account.name); })}>
            {account.stale && <Pill label={t("connectApps.signInAgain")} data-again="" disabled={busy} aria-label={t("connectApps.signInAgain.account", { service: name, account: account.title })} onClick={() => { setAgain(account.name); onReconnect(account.name); }} />}
          </AccountRow>
        ))}
        {busy && !redoing ? <WaitingRow name={name} mark={<AccountMark add />} onCancel={onCancel} />
          : <AddRow name={t("tokenApps.addAnother")} hint={t("connectApps.addAccount.hint")} inputLabel={t("connectors.aliasAriaAnother", { service: name })} maxLength={64} busy={busy} onAdd={(label) => { setAgain(null); use.keepUsual(); onAdd(label); }} />}
      </AccountsCard>
      <BotAccountRows service={name} accounts={named} bots={bots} use={use} />
    </>
  );
}
