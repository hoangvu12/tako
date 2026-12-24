import { isIP } from "node:net";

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

export function takoItself(): OffLimits[] {
  const thisComputer = Object.values(interfaceTable()).flatMap((entries) => (entries ?? []).map(({ address }): [string, number] => [address, isIP(address) === 6 ? 128 : 32]));
  return [
    { closedPorts: listeningPorts(), atNetworks: [...LOOPBACK, ...UNSPECIFIED, ...FAKE_IP, ...thisComputer] },
    { closedPorts: [linkPort()], atNetworks: TAILNET },
  ];
}
