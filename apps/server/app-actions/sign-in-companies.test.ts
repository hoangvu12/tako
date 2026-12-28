import { expect, it } from "vite-plus/test";

import { builtInCatalog } from "./catalog.ts";
import { signInCompanies } from "./sign-in-companies.ts";
import { allowsSomeOf } from "./scopes.ts";

const { apps } = builtInCatalog();

it("puts the apps together that one sign-in can connect, and no others", () => {
  const companies = [...signInCompanies(apps)];
  const members = Object.fromEntries(companies.map(([, { name }]) => [name, companies.filter(([, other]) => other.name === name).map(([id]) => id).sort()]));
  expect(members).toEqual({
    Google: ["gmail", "google-my-business", "googlecalendar", "googlecontacts", "googledocs", "googledrive", "googleforms", "googlesheets", "googletasks"],
    Microsoft: ["excel", "microsoft-365-people", "microsoft-365-planner", "microsoft-copilot", "microsoft-outlook-calendar", "microsoft_teams", "microsoft_todo", "one_drive", "onenote", "outlook", "share_point"],
    Zoho: ["zoho", "zoho-bookings", "zoho_books", "zoho_campaigns", "zoho_desk"],
  });
});

it("reads what was allowed the way each company writes it", () => {
  const asked = (id: string) => apps.find((app) => app.id === id)!.signIn!.scopes;
  const google = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/spreadsheets";
  expect([allowsSomeOf(asked("googlesheets"), google), allowsSomeOf(asked("googledrive"), google)]).toEqual([true, false]);
  const microsoft = "profile openid email https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadWrite";
  expect([allowsSomeOf(asked("outlook"), microsoft), allowsSomeOf(asked("microsoft-outlook-calendar"), microsoft)]).toEqual([true, false]);
  expect(allowsSomeOf(asked("zoho_books"), undefined)).toBe(true);
});
