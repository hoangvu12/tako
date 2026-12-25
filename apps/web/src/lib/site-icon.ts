const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Google's address for a site's icon (a 404 without a picture when it knows none), or null for anything that is not a public site name. */
export function siteIconUrl(domain: string | null | undefined): string | null {
  const name = String(domain ?? "").trim().toLowerCase().replace(/\.$/, "");
  return DOMAIN.test(name) ? `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&drop_404_icon=true&size=64&url=http://${name}` : null;
}

export function listingDomain(website: string | undefined): string | null {
  if (!website) return null;
  try { return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, ""); } catch { return null; }
}
