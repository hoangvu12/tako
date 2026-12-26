import type { ConnectorCardData } from "../../../packages/shared/connector-card.ts";
import type { Message } from "../../../apps/web/src/state/store";
import type { GalleryScenario } from "./fixtures.ts";

const ASKED = "Can you watch my inbox and tell me when the invoice from Harrow Studio comes in?";
const OFFER = "Sure. Connect Gmail and I'll keep an eye on it.";
const base = Date.UTC(2026, 10, 14, 13, 34, 0);

function chat(id: string, card: Partial<ConnectorCardData>, after: string[] = []): Message[] {
  const connector: ConnectorCardData = { slug: "gmail", label: "Gmail", description: "Connect Gmail so the bot can continue", reason: "So I can watch for the invoice from Harrow Studio.", status: "required", resumeKey: "r1", ...card };
  return [
    { id: `${id}-u`, role: "user", kind: "text", text: ASKED, at: base },
    { id: `${id}-b`, role: "bot", kind: "text", text: OFFER, at: base + 30_000, turnTerminal: true },
    { id: `${id}-card`, role: "bot", kind: "connector", at: base + 60_000, connector },
    ...after.map((text, index): Message => ({ id: `${id}-after-${index}`, role: "bot", kind: "text", text, at: base + 90_000 + index * 30_000, turnTerminal: true })),
  ];
}

export const CONNECT_CARD_SCENARIOS: GalleryScenario[] = [
  { id: "connect-asks", title: "A connect card asks, with the bot's own reason", messages: () => chat("asks", {}) },
  { id: "connect-waiting", title: "A connect card waits for the sign-in in the browser", messages: () => chat("waiting", { status: "authorizing" }) },
  { id: "connect-failed", title: "A connect card whose sign-in did not finish", messages: () => chat("failed", { status: "failed" }) },
  { id: "connect-connected", title: "A connect card once connected, the bot carrying on", messages: () => chat("connected", { status: "connected", connectedAs: "Gmail", resumed: true }, ["Thanks, I can see your mail now. Nothing from Harrow Studio yet. I'll tell you when it lands."]) },
  { id: "connect-long", title: "A connect card with a long app name and a long reason", messages: () => chat("long", { label: "Microsoft Dynamics 365 Business Central", slug: "dynamics", reason: "So I can look through every open purchase order and tell you which supplier invoices are still waiting on a second approval." }) },
];
