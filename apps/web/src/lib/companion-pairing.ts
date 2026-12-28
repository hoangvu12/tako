import { qrEndpoints, type CompanionEndpoint } from "../../../../packages/shared/pairing-link";

export type { CompanionEndpoint, CompanionEndpointKind } from "../../../../packages/shared/pairing-link";

export type CompanionPairingRouteMode = "local" | "tailscale";

export interface CompanionPairingRouteSource {
  port: number;
  tailnetName?: string;
  lan?: string | null;
  hosts?: string[];
  endpoints?: CompanionEndpoint[];
  discovery?: { advertising: boolean; name: string };
}

export interface CompanionPairingRoute {
  address: string;
  port: number;
  endpoints: CompanionEndpoint[];
}

export interface CompanionPairingRoutePin {
  route: CompanionPairingRoute;
  protectedEndpoint: CompanionEndpoint | null;
}

const directHTTPOrigin = (host: string, port: number): string => {
  const authority = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `http://${authority}:${port}`;
};

function pairingRoute(preferred: CompanionEndpoint, others: CompanionEndpoint[]): CompanionPairingRoute {
  const parsed = new URL(preferred.url);
  return {
    address: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 80,
    endpoints: [preferred, ...others.filter((endpoint) => endpoint.url !== preferred.url)].map((endpoint, index) => ({ ...endpoint, priority: index * 100 })),
  };
}

export function companionPairingRoute(
  source: CompanionPairingRouteSource,
  mode: CompanionPairingRouteMode,
): CompanionPairingRoute | null {
  const advertised = qrEndpoints(source.endpoints);
  if (mode === "tailscale") {
    let preferred = advertised.find((endpoint) => endpoint.kind === "tailnet") ?? null;
    if (!preferred && source.tailnetName?.trim()) {
      preferred = qrEndpoints([{
        url: directHTTPOrigin(source.tailnetName.trim(), source.port),
        kind: "tailnet",
        priority: 0,
      }])[0] ?? null;
    }
    if (!preferred) return null;

    return pairingRoute(preferred, advertised.filter((endpoint) => ["hosted", "tailnet"].includes(endpoint.kind)));
  }

  let preferred = advertised.find((endpoint) => endpoint.kind === "lan")
    ?? (source.discovery?.advertising
      ? advertised.find((endpoint) => endpoint.kind === "bonjour")
      : null)
    ?? null;
  if (!preferred) {
    const fallbackHost = source.lan?.trim()
      || (source.discovery?.advertising
        ? source.hosts?.find((host) => host.trim().toLowerCase().endsWith(".local"))
        : null);
    if (!fallbackHost) return null;
    preferred = qrEndpoints([{
      url: directHTTPOrigin(fallbackHost.trim(), source.port),
      kind: fallbackHost.trim().toLowerCase().endsWith(".local") ? "bonjour" : "lan",
      priority: 0,
    }])[0] ?? null;
  }
  if (!preferred) return null;

  return pairingRoute(preferred, [
    ...advertised.filter((endpoint) => endpoint.kind === "hosted"),
    ...advertised.filter((endpoint) => !["hosted", "tailnet"].includes(endpoint.kind)),
  ]);
}

/** Security: frozen per QR, so a later refresh cannot reinterpret the one-time credential as Tailscale or plain LAN. */
export function companionPairingRoutePin(
  source: CompanionPairingRouteSource,
  mode: CompanionPairingRouteMode,
): CompanionPairingRoutePin | null {
  const route = companionPairingRoute(source, mode);
  if (!route) return null;

  return { route, protectedEndpoint: mode === "local" ? null : route.endpoints[0]! };
}

/** Security: no silent substitution of another protected endpoint. A new transport needs a fresh pairing credential. */
export function companionPairingRoutePinAvailable(
  source: Pick<CompanionPairingRouteSource, "endpoints">,
  pin: CompanionPairingRoutePin,
): boolean {
  if (!pin.protectedEndpoint) return true;
  return qrEndpoints(source.endpoints).some(
    (endpoint) => endpoint.kind === pin.protectedEndpoint?.kind
      && endpoint.url === pin.protectedEndpoint.url,
  );
}
