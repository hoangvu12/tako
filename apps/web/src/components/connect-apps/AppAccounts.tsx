import { useState } from "react";

import { disconnectAccount } from "@/lib/connected-apps";
import { signInProblem } from "@/lib/app-sign-in";
import { t } from "@/lib/i18n";
import type { AppListing, ConnectedAccount } from "../../../../../packages/shared/connected-apps";
import { Icon } from "../Icon";
import { MissingDevicesLine } from "../MissingDevicesLine";
import { Select } from "../Select";
import { defaultAccount, useAccountChoices, workingAccounts } from "./account-choices";

export interface AppBot { id: string; name: string; offline?: boolean }

/** An app's accounts: who each one is, which one bots use, signing in again and disconnecting. */
export function AppAccounts({ listing, accounts, bots, busy, onReconnect, onAdd }: {
  listing: AppListing;
  accounts: ConnectedAccount[];
  bots: AppBot[];
  busy: boolean;
  onReconnect: (account: ConnectedAccount) => void;
  onAdd: (label: string) => void;
}) {
  const { choices, choose } = useAccountChoices();
  const [choiceFailed, setChoiceFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const working = workingAccounts(accounts);
  const usual = defaultAccount(accounts, choices.defaults[listing.id]);
  const pick = (accountId: string | null, botId?: string) => {
    setChoiceFailed(false);
    void choose(listing.id, accountId, botId).then((ok) => { if (!ok) setChoiceFailed(true); });
  };
  const pickedBots = bots.filter((bot) => choices.bots[bot.id]?.[listing.id]);
  const showBots = usual !== undefined && (working.length > 1 || pickedBots.some((bot) => !working.some((account) => account.id === choices.bots[bot.id]![listing.id])));

  return (
    <>
      <div data-accounts="">
        <h3 className="ca-group-label">{t("connectApps.accounts")}</h3>
        <div className="ca-card">
          {accounts.map((account) => (
            <AccountRow key={account.id} account={account} listing={listing} busy={busy} isDefault={working.length > 1 && usual?.id === account.id}
              onMakeDefault={working.length > 1 && !account.needsReconnect && usual?.id !== account.id ? () => pick(account.id) : undefined}
              onReconnect={() => onReconnect(account)} />
          ))}
          {adding ? (
            <form className="ca-alias" onSubmit={(event) => {
              event.preventDefault();
              if (!label.trim()) return;
              onAdd(label.trim());
              setAdding(false);
              setLabel("");
            }}>
              <input autoFocus value={label} maxLength={64} onChange={(event) => setLabel(event.target.value)}
                placeholder={t("connectors.aliasPlaceholder")} aria-label={t("connectors.aliasAriaAnother", { service: listing.label })} />
              <button type="submit" className="ca-primary" disabled={busy}><span>{t("connectors.action.continue")}</span></button>
              <button type="button" className="ca-link ca-cancel" onClick={() => { setAdding(false); setLabel(""); }}>{t("common.cancel")}</button>
            </form>
          ) : (
            <div className="ca-card-row">
              <button type="button" className="ca-pill" disabled={busy} onClick={() => setAdding(true)}><span>{t("tokenApps.addAnother")}</span></button>
            </div>
          )}
        </div>
      </div>
      {showBots && bots.length > 0 && (
        <div data-account-bots="">
          <h3 className="ca-group-label">{t("connectApps.botsUse")}</h3>
          <div className="ca-card">
            {bots.map((bot) => {
              const own = choices.bots[bot.id]?.[listing.id];
              const lost = own !== undefined && !working.some((account) => account.id === own);
              return (
                <label key={bot.id} className="ca-card-row" data-account-bot={bot.id}>
                  <span>{bot.name}{lost && <small data-tone="danger">{t("connectApps.botsUse.gone")}</small>}</span>
                  <Select variant="pill" size="sm" className="ml-auto max-w-[220px]" disabled={bot.offline} value={own ?? ""}
                    aria-label={t("connectApps.botsUse.aria", { bot: bot.name, service: listing.label })}
                    onChange={(event) => pick(event.target.value || null, bot.id)}>
                    {lost && <option value={own} disabled>{t("connectApps.botsUse.pick")}</option>}
                    <option value="">{t("connectApps.botsUse.default", { name: usual.label })}</option>
                    {working.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                  </Select>
                </label>
              );
            })}
          </div>
          <MissingDevicesLine devices={choices.missingDevices} />
        </div>
      )}
      {choiceFailed && <p role="alert" className="ca-notice" data-tone="danger">{t("connectApps.account.choiceFailed")}</p>}
    </>
  );
}

function AccountRow({ account, listing, busy, isDefault, onMakeDefault, onReconnect }: {
  account: ConnectedAccount;
  listing: AppListing;
  busy: boolean;
  isDefault: boolean;
  onMakeDefault?: () => void;
  onReconnect: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const names = { account: account.label, service: listing.label };
  const disconnect = () => {
    setRemoving(true);
    setProblem(null);
    disconnectAccount(account.id).catch((cause: unknown) => { setRemoving(false); setConfirming(false); setProblem(signInProblem(cause)); });
  };
  return (
    <div data-account={account.id}>
      <div className="ca-card-row ca-account-row">
        <span data-glyph="" aria-hidden="true"><Icon name="person" size={16} /></span>
        <span>
          {account.label}
          {isDefault && <span className="ca-account-tag" data-tone="quiet">{t("connectApps.account.default")}</span>}
          {account.needsReconnect && <span className="ca-account-tag" data-needs-reconnect="">{t("connectApps.account.needsReconnect")}</span>}
          {account.identity && account.identity !== account.label && <small>{account.identity}</small>}
        </span>
        {!confirming && (
          <span className="ca-account-actions">
            {onMakeDefault && (
              <button type="button" className="ca-pill" disabled={busy} aria-label={t("connectApps.account.makeDefaultAria", { title: account.label })} onClick={onMakeDefault}>
                <span>{t("connectApps.account.makeDefault")}</span>
              </button>
            )}
            {account.needsReconnect && (
              <button type="button" className="ca-pill" disabled={busy} aria-label={t("connectors.reconnectAria", names)} onClick={onReconnect}><span>{t("connectors.action.reconnect")}</span></button>
            )}
            <button type="button" className="ca-pill" disabled={busy} aria-label={t("connectors.disconnectAria", names)} onClick={() => setConfirming(true)}><span>{t("connectors.disconnect")}</span></button>
          </span>
        )}
      </div>
      {confirming && (
        <div className="ca-disconnect" role="group" aria-label={t("connectors.disconnectAria", names)}>
          <p>{t(account.way === "key" ? "connectApps.account.disconnectKey" : "connectApps.account.disconnectWhat", { name: listing.label })}</p>
          <div className="ca-connect-row">
            <button type="button" autoFocus className="ca-pill" data-tone="danger-solid" disabled={removing} aria-busy={removing || undefined} onClick={disconnect}><span>{t("connectors.disconnect")}</span></button>
            <button type="button" className="ca-link ca-cancel" disabled={removing} onClick={() => setConfirming(false)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
      {problem && <p role="alert" className="ca-card-row">{problem}</p>}
    </div>
  );
}
