import type { AppListing } from "../../../packages/shared/connected-apps.ts";
import type { CatalogApp } from "./catalog.ts";
import { wordsOf } from "./scopes.ts";

const TICKED_BEFOREHAND: ReadonlySet<string> = new Set([
  "gmail", "googlecalendar", "googledrive", "googlesheets",
  "outlook", "microsoft-outlook-calendar", "one_drive", "excel",
  "zoho", "zoho_books", "zoho_desk",
]);

type SignIn = NonNullable<CatalogApp["signIn"]>;

const servicesAsked = ({ scopes }: SignIn) => [...new Set(wordsOf(scopes).flatMap((scope) => URL.parse(scope)?.host ?? []))].sort();

const sharedBy = (signIn: SignIn) => JSON.stringify([signIn.clientId, signIn.authorizeUrl, signIn.tokenUrl, signIn.parameters, signIn.authorizationMethod, servicesAsked(signIn)]);

function commonestFirstWord(apps: readonly CatalogApp[]): string {
  const counts = new Map<string, number>();
  for (const { label } of apps) {
    const [first] = label.split(" ") as [string];
    counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  return [...counts].reduce((most, one) => (one[1] > most[1] ? one : most))[0];
}

export function signInCompanies(apps: readonly CatalogApp[]): ReadonlyMap<string, NonNullable<AppListing["signInCompany"]>> {
  const together = new Map<string, CatalogApp[]>();
  for (const app of apps) if (app.signIn) together.set(sharedBy(app.signIn), [...(together.get(sharedBy(app.signIn)) ?? []), app]);
  return new Map([...together.values()].filter((group) => group.length > 1).flatMap((group) => {
    const name = commonestFirstWord(group);
    return group.map(({ id }) => [id, { name, ...(TICKED_BEFOREHAND.has(id) ? { ticked: true as const } : {}) }] as const);
  }));
}
