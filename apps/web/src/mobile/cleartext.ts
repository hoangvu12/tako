/** Security: Android's network security config matches names, never IP ranges, so its base config permits cleartext and this guard is what keeps plain http off public names. */
export function cleartextAllowed(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") && host.endsWith("]")) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  if (host === "localhost") return true;
  const labels = host.split(".");
  if (labels.includes("")) return false;
  return host.endsWith(".local") || host.endsWith(".ts.net");
}

export class CleartextRefused extends TypeError {
  constructor(readonly host: string) {
    super(`plain http to ${host} is not allowed`);
    this.name = "CleartextRefused";
  }
}

export function refuseCleartext({ protocol, hostname }: URL): void {
  if ((protocol === "http:" || protocol === "ws:") && !cleartextAllowed(hostname)) throw new CleartextRefused(hostname);
}

export function guardCleartext(send: typeof fetch, base: () => string): typeof fetch {
  return (input, init) => {
    let url: URL;
    try {
      url = new URL(input instanceof Request ? input.url : String(input), base());
    } catch {
      return send(input, init);
    }
    try { refuseCleartext(url); }
    catch (refused) { return Promise.reject(refused); }
    return send(input, init);
  };
}
