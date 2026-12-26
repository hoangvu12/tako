import { readFileSync } from "node:fs";

import { mcpOAuthRedirectUri } from "../mcp-oauth.ts";
import { isFree } from "./ports.ts";

/** The lowest port the OS hands out itself: Linux's ip_local_port_range, else IANA's dynamic range (macOS, Windows). */
function ephemeralFloor(): number {
  try {
    return Number(readFileSync("/proc/sys/net/ipv4/ip_local_port_range", "utf8").trim().split(/\s+/)[0]) || 49_152;
  } catch {
    return 49_152;
  }
}

const redirectPortDerivedFrom = (url: string): number => Number(new URL(mcpOAuthRedirectUri(url)).port);

export async function withFreeSignInPort(url: string): Promise<string> {
  const lowestEphemeralPort = ephemeralFloor();
  for (let attempt = 0; attempt < 200; attempt++) {
    const candidate = new URL(url);
    candidate.searchParams.set("app", String(attempt));
    const port = redirectPortDerivedFrom(candidate.toString());
    if (port < lowestEphemeralPort && await isFree(port)) return candidate.toString();
  }
  throw new Error(`no free sign-in redirect port below ${lowestEphemeralPort} for ${url}`);
}
