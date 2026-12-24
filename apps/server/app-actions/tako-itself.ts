import { isIP } from "node:net";

import { NOT_PUBLIC_NETWORKS } from "../../desktop/egress-addresses.mjs";
import { listeningPorts } from "../browser/egress/registry.ts";
import { linkPort } from "../device-link/link-port.ts";
import { interfaceTable } from "../device-link/network-addresses.ts";
import type { OffLimits } from "./runner-protocol.ts";

const LOOPBACK: OffLimits["atNetworks"] = [["127.0.0.0", 8], ["::1", 128]];
/** The unspecified address connects to this computer on Linux and macOS. */
const UNSPECIFIED: OffLimits["atNetworks"] = [["0.0.0.0", 32], ["::", 128]];
/** Clash, Surge and other proxies in TUN mode answer any name from here and connect from this computer. */
const FAKE_IP: OffLimits["atNetworks"] = [["198.18.0.0", 15]];
/** Tailscale gives every device an address from here (RFC 6598). */
const TAILNET: OffLimits["atNetworks"] = [["100.64.0.0", 10]];

const inIPv6 = ([network, prefix]: [string, number]): [string, number][] => isIP(network) === 4 ? [[`64:ff9b::${network}`, 96 + prefix]] : [];

export function offLimitsFor(asked: "event" | "action"): OffLimits[] {
  const thisComputer = Object.values(interfaceTable()).flatMap((entries) => (entries ?? []).map(({ address }): [string, number] => [address, isIP(address) === 6 ? 128 : 32]));
  const inside = [...NOT_PUBLIC_NETWORKS.filter(([network]) => network !== FAKE_IP[0]![0]), ...thisComputer];
  return [
    ...(asked === "event" ? [{ closedPorts: "all", atNetworks: [...inside, ...inside.flatMap(inIPv6), ["2002::", 16]] } satisfies OffLimits] : []),
    { closedPorts: listeningPorts(), atNetworks: [...LOOPBACK, ...UNSPECIFIED, ...FAKE_IP, ...thisComputer] },
    { closedPorts: [linkPort()], atNetworks: TAILNET },
  ];
}
