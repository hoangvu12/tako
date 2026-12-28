export interface Loopback { authorizationUrl: string; port: number; path: string }

export function chatgptPlanLink(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.origin === "https://auth.openai.com" && url.pathname === "/api/accounts/authorize" && !url.username && !url.password && !url.hash ? url.href : null;
  } catch { return null; }
}

export function loopbackOf(authorizationUrl: string | null | undefined): Loopback | null {
  const link = httpsLink(authorizationUrl);
  if (!link) return null;
  try {
    const redirect = new URL(new URL(link).searchParams.get("redirect_uri") ?? "");
    const port = Number(redirect.port);
    if (redirect.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(redirect.hostname) || !Number.isInteger(port) || port < 1024) return null;
    return { authorizationUrl: link, port, path: redirect.pathname };
  } catch { return null; }
}

export function httpsLink(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
