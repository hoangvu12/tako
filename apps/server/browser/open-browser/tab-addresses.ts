import { z } from "zod";

import type { ComputerTarget } from "../../computers/computer-tools.ts";
import { purchaseGate } from "../../purchase-gate.ts";

export const TAB_ADDRESSES_TOOL = "agent_browser_tab_addresses";

export const tabAddresses = z.object({ addresses: z.array(z.string()) });

export async function seeTabsOrSayWhyNot(browserSession: string, computer: ComputerTarget, signal: AbortSignal): Promise<string | null> {
  const { content, isError, structuredContent } = await computer.call(TAB_ADDRESSES_TOOL, {}, signal);
  if (isError) return content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
  purchaseGate.seeTabs(browserSession, tabAddresses.parse(structuredContent).addresses);
  return null;
}
