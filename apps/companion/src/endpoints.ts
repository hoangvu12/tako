import { tailscaleAddress } from "../../server/device-link/network-addresses.ts";
import { defaultHostName } from "./mdns.ts";

interface CompanionEndpoint {
  url: string;
  kind: "tailnet" | "lan" | "bonjour";
  priority: number;
}

export const MAX_COMPANION_ENDPOINTS = 8;

const httpOrigin = (host: string, port: number): string => {
  const authority = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${authority}:${port}`;
};

/** Best first: the routes in the host list's order, Bonjour last. The cap
 * bounds QR size and the connection walk. */
export function companionEndpointCandidates(
  port: number,
  addresses: string[],
  magicDnsName: string | null,
  bonjourHost: string = defaultHostName(),
): CompanionEndpoint[] {
  const tailscale = tailscaleAddress(addresses);
  const candidates: CompanionEndpoint[] = [];

  if (tailscale && magicDnsName) {
    candidates.push({ url: httpOrigin(magicDnsName, port), kind: "tailnet", priority: 100 });
  }
  addresses.forEach((address, index) => {
    if (address !== tailscale) {
      candidates.push({ url: httpOrigin(address, port), kind: "lan", priority: 200 + index });
    }
  });
  candidates.push({ url: httpOrigin(bonjourHost, port), kind: "bonjour", priority: 300 });

  const seen = new Set<string>();
  const ordered = candidates
    .sort((left, right) => left.priority - right.priority)
    .filter((endpoint) => {
      if (seen.has(endpoint.url)) return false;
      seen.add(endpoint.url);
      return true;
    });

  if (ordered.length <= MAX_COMPANION_ENDPOINTS) return ordered;
  const bonjour = ordered.find((endpoint) => endpoint.kind === "bonjour")!;
  const head = ordered.filter((endpoint) => endpoint.kind !== "bonjour").slice(0, MAX_COMPANION_ENDPOINTS - 1);
  return [...head, bonjour];
}
