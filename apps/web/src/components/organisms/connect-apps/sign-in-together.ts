import type { AppListing, ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import { popularity } from "./catalog";

export interface SignInTogether { company: string; app: AppListing; others: AppListing[]; ticked: string[] }

export function signInTogether(app: AppListing, listings: readonly AppListing[], accounts: readonly ConnectedAccount[], reconnects: boolean, chosenBefore?: readonly string[]): SignInTogether | null {
  const company = app.signInCompany?.name;
  if (!company) return null;
  const accountsOf = ({ id }: AppListing) => accounts.filter((account) => account.app === id);
  const ranOut = (one: AppListing) => accountsOf(one).length > 0;
  const chosen = (one: AppListing) => chosenBefore ? chosenBefore.includes(one.id) : ranOut(one) || (!reconnects && one.signInCompany?.ticked === true);
  const others = listings
    .filter((one) => one.id !== app.id && one.signInCompany?.name === company && accountsOf(one).every((account) => account.needsReconnect) && (!reconnects || ranOut(one)))
    .sort((a, b) => Number(chosen(b)) - Number(chosen(a)) || (popularity(a) === popularity(b) ? 0 : popularity(a) - popularity(b)));
  return others.length ? { company, app, others, ticked: others.filter(chosen).map(({ id }) => id) } : null;
}
