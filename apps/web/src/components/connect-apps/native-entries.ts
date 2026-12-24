import type { LocaleKey } from "@/locales";
import { connectorDescription } from "@/lib/app-catalog";
import { t } from "@/lib/i18n";
import { HOSTED_MCP_APPS } from "@/lib/hosted-mcp-apps";
import { TOKEN_APPS, type TokenAppId } from "../../../../../packages/shared/app-tokens";
import { NATIVE_CONNECTORS } from "../../../../../packages/shared/native-connectors";
import type { DirectoryApp } from "../../../../../packages/shared/connector-directory";
import type { AppListing } from "../../../../../packages/shared/connected-apps";
import { grokCategories, type AppEntry } from "./catalog";
import { appLogoAddress, listingDomain } from "@/lib/site-icon";
import { appLogo } from "./logos";

/** Any MCP server by its URL, kept with the MCP servers Settings has. */
export const CUSTOM_MCP = "custom-mcp";
export const GMAIL = "gmail";
export const EMAIL = "email";
export const OWN_SERVER_ICON: AppEntry["icon"] = { glyph: { name: "server", paint: "#4a4a4a" } };

function logoIcon(...names: string[]): AppEntry["icon"] {
  const logo = appLogo(...names);
  return logo ? { image: logo.src, padded: logo.padded } : {};
}

/** Their pictures are these letters set small, which our tile draws at a readable size. */
const LETTERS = new Set(["imap", "smtp"]);

export function listingIcon(listing: Pick<AppListing, "id" | "label" | "website">): AppEntry["icon"] {
  if (LETTERS.has(listing.id)) return {};
  const known = logoIcon(listing.id, listing.label);
  return known.image ? known : { logo: appLogoAddress(listing.id), domain: listingDomain(listing.website), padded: true };
}

export function listingEntry(listing: AppListing): AppEntry {
  return {
    id: listing.id, kind: "app", label: listing.label, description: connectorDescription({ label: listing.label, blurb: listing.about }),
    categories: grokCategories(listing.categories), icon: listingIcon(listing), website: listingDomain(listing.website) ?? undefined, keywords: listing.id,
  };
}

/** Our bundled logo when we have one, else the vendor site's own icon through /api/site-icon. */
export function remoteIcon(app: DirectoryApp): AppEntry["icon"] {
  const known = logoIcon(app.id, app.label);
  return known.image ? known : { domain: app.domain };
}

const TOKEN_CATEGORY: Record<TokenAppId, string> = {
  github: "developer code", notion: "documents notes", linear: "project management", airtable: "database", todoist: "task",
  trello: "project management", clickup: "project management", hubspot: "crm", jira: "project management", shopify: "commerce",
  stripe: "payments", cloudflare: "developer cloud", googledrive: "file storage", dropbox: "file storage",
};

export function nativeEntries(): AppEntry[] {
  return [
    { id: "1password", kind: "logins", label: "1Password", description: t("connectApps.onePassword.description"), categories: ["credentials"], icon: logoIcon("1password"), website: "1password.com", keywords: "password vault logins" },
    { id: EMAIL, kind: "native", label: t("email.title"), description: t("email.description"), categories: ["communication"], icon: { glyph: { name: "envelope", paint: "#2f6fed" } }, keywords: "email mail imap smtp mailbox" },
    { id: "x", kind: "native", label: t("apps.x.title"), description: t("apps.x.description"), categories: ["marketing"], icon: logoIcon("x"), website: "x.com", keywords: "x twitter posts", ownCardInOneClick: true },
    { id: GMAIL, kind: "native", label: "Gmail", description: t("tokenApps.gmail.description"), categories: ["communication"], icon: logoIcon("gmail"), website: "mail.google.com", keywords: "gmail google mail app password imap" },
    ...TOKEN_APPS.map((app): AppEntry => ({
      id: app.id, kind: "token", label: app.label, description: t(`tokenApps.description.${app.id}` as LocaleKey), categories: grokCategories([TOKEN_CATEGORY[app.id]]),
      icon: logoIcon(app.id, app.label).image ? logoIcon(app.id, app.label) : { domain: app.domain }, website: app.domain, keywords: `${app.id} token api key`,
      ...(NATIVE_CONNECTORS.some((one) => one.id === app.id && one.flow !== "device") ? { ownCardInOneClick: true } : {}),
    })),
    { id: CUSTOM_MCP, kind: "native", label: t("connectApps.ownServer"), description: t("connectApps.ownServer.about"), categories: ["code"], icon: OWN_SERVER_ICON, keywords: "custom mcp server url remote http headers oauth" },
    ...HOSTED_MCP_APPS.map((app): AppEntry => ({
      id: app.id, kind: "hosted", label: app.label, description: t(app.description), categories: ["finance"],
      icon: "image" in app.icon ? { image: app.icon.image, padded: true } : { glyph: { name: "credit-card", paint: "rgb(48 49 54)" } }, website: new URL(app.url).hostname.replace(/^mcp\./, ""), keywords: app.keywords, ownCardInOneClick: true,
    })),
  ];
}
