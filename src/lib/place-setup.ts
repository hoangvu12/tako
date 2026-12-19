// Adding a place: dusk cloud, or a server of the person's own reached at an address it serves (main's
// connectHostedWorkspace).
import { useSyncExternalStore } from "react";
import { RELEASES_PAGE } from "../../shared/release-notes";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const CODE = /^([A-Z0-9]{4})-?([A-Z0-9]{4})-?([A-Z0-9]{4})$/;

function serverOrigin(typed: string): URL | null {
  let url: URL;
  // a bare loopback address is an SSH tunnel, which speaks plain http
  const scheme = /^(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/i.test(typed) ? "http" : "https";
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `${scheme}://${typed}`); } catch { return null; }
  const loopback = LOOPBACK.has(url.hostname);
  if (url.username || url.password || url.search || !(url.protocol === "https:" || (url.protocol === "http:" && loopback))) return null;
  if (!loopback && !url.hostname.includes(".")) return null;
  return url;
}

function withCode(origin: string, code: string): { link: string } | { error: "code" } {
  const parts = CODE.exec(code.replace(/[\s-]+/g, "").toUpperCase());
  return parts ? { link: `${origin}/pair#code=${parts[1]}-${parts[2]}-${parts[3]}` } : { error: "code" };
}

/** The pairing link in what `duskbot pair` printed, pasted whole or as one line: its public https link before the
 * loopback one it also prints, which on this computer would name this app's own server. */
export function pastedPairingLink(text: string): string | null {
  const found = Array.from(text.matchAll(/https?:\/\/[^\s"'<>`]+?\/pair\/?#code=([A-Za-z0-9]{4}-?[A-Za-z0-9]{4}-?[A-Za-z0-9]{4})/g), (match) => {
    const url = serverOrigin(match[0].slice(0, match[0].indexOf("/pair")));
    const made = url ? withCode(url.origin, match[1]!) : null;
    return made && "link" in made ? { link: made.link, loopback: LOOPBACK.has(url!.hostname) } : null;
  }).filter((one) => one !== null);
  return (found.find((one) => !one.loopback) ?? found[0])?.link ?? null;
}

/** What `duskbot pair` printed on a server with no address of its own: only its "this computer:" link, which names the
 * server's own loopback. Opened here it would reach this app's own server, never that one. */
export function onlyServerLocalLink(text: string): boolean {
  return /this computer:\s*https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])/i.test(text)
    && Array.from(text.matchAll(/https?:\/\/([^\s/:"'<>`]+)[^\s"'<>`]*\/pair\/?#code=/g)).every((match) => LOOPBACK.has(match[1]!.toLowerCase()));
}

/** The pairing link main opens, from what the person typed: a pairing link (or the lines `duskbot pair` printed around
 * it), or an address (https, or plain http on this computer for an SSH tunnel) and an optional code. */
export function pairingLink(address: string, code: string): { link: string } | { error: "address" | "code" | "serverLocal" } {
  const typed = address.trim();
  if (!typed) return { error: "address" };
  if (onlyServerLocalLink(typed)) return { error: "serverLocal" };
  if (/#code=/.test(typed)) {
    const link = pastedPairingLink(typed);
    return link ? { link } : { error: "address" };
  }
  const url = serverOrigin(typed);
  if (!url) return { error: "address" };
  if (!code.trim()) return { link: url.origin };
  return withCode(url.origin, code);
}

/** False on a page this app's window shows from elsewhere (dusk cloud, a server) and while it is another computer's remote
 * client: a server of one's own is added only from this computer's own page. */
export function thisComputerPage(): boolean {
  if (typeof window === "undefined" || window.duskDesktop?.remoteClient?.active) return false;
  return !(window.duskDesktop?.app && window.duskDesktop.app.ownPage === false);
}

/** The server package of this app's own release, installed with npm on the server. */
export function serverInstallCommand(version: string): string {
  return `npm install -g ${RELEASES_PAGE}/download/v${version}/duskbot-${version}.tgz`;
}

/** Where the sheet opens: the first choice, or straight at a server of one's own. */
export type PlaceSetupStart = "choose" | "server";
let open: { start?: PlaceSetupStart } | null = null;
const watchers = new Set<() => void>();
const tell = () => { for (const watch of Array.from(watchers)) watch(); };
export function openPlaceSetup(start?: PlaceSetupStart): void { open = start ? { start } : {}; tell(); }
export function closePlaceSetup(): void { open = null; tell(); }
export function usePlaceSetupOpen(): { start?: PlaceSetupStart } | null {
  return useSyncExternalStore((watch) => { watchers.add(watch); return () => { watchers.delete(watch); }; }, () => open, () => null);
}
