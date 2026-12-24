import { isIP } from "node:net";

import { LINK_LOCAL_AND_METADATA_NETWORKS, NOT_PUBLIC_NETWORKS } from "../../desktop/egress-addresses.mjs";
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

const withNat64 = (networks: readonly [string, number][]): [string, number][] => [...networks, ...networks.filter(([network]) => isIP(network) === 4).map(([network, prefix]): [string, number] => [`64:ff9b::${network}`, 96 + prefix])];

export function offLimitsFor(asked: "event" | "action"): OffLimits[] {
  const thisComputer = Object.values(interfaceTable()).flatMap((entries) => (entries ?? []).map(({ address }): [string, number] => [address, isIP(address) === 6 ? 128 : 32]));
  const inside = [...NOT_PUBLIC_NETWORKS.filter(([network]) => network !== FAKE_IP[0]![0]), ...thisComputer];
  return [
    ...(asked === "event" ? [
      { closedPorts: "all", atNetworks: [...withNat64(LINK_LOCAL_AND_METADATA_NETWORKS), ["2002::", 16]] },
      { closedPorts: "all", exceptAccount: true, atNetworks: withNat64(inside) },
    ] satisfies OffLimits[] : []),
    { closedPorts: listeningPorts(), atNetworks: [...LOOPBACK, ...UNSPECIFIED, ...FAKE_IP, ...thisComputer] },
    { closedPorts: [linkPort()], atNetworks: TAILNET },
  ];
}
