// a site's own icon, fetched by the app so no icon service learns which sites appear here
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** The app's address for a site's icon, or null for anything that is not a public site name. */
export function siteIconUrl(domain: string | null | undefined): string | null {
  const name = String(domain ?? "").trim().toLowerCase().replace(/\.$/, "");
  return DOMAIN.test(name) ? `/api/site-icon?domain=${encodeURIComponent(name)}` : null;
}

/** The logo Tako keeps for an app in its list, drawn once as a small PNG. */
export const appLogoAddress = (app: string): string => `/api/site-icon?app=${encodeURIComponent(app.toLowerCase())}`;

/** The site name in an app's website address. */
export function listingDomain(website: string | undefined): string | null {
  if (!website) return null;
  try { return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, ""); } catch { return null; }
}
