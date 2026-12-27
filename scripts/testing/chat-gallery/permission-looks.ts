import type { Message, OptionCardData } from "../../../apps/web/src/state/store";
import type { GalleryScenario } from "./fixtures.ts";

const base = Date.UTC(2026, 10, 14, 18, 30, 0);
const RULE = "Sharing files by link from Google Drive";
const WHY = "The second AI stopped this: you asked to get the file ready for Dana, not to open it to everyone.";

function chat(name: string, asked: string, cards: Array<Partial<OptionCardData>>, after?: string): Message[] {
  return [
    { id: `${name}-u`, role: "user", kind: "text", text: asked, at: base },
    { id: `${name}-b`, role: "bot", kind: "text", text: "On it.", at: base + 30_000, turnTerminal: true },
    ...cards.map((card, index): Message => ({
      id: `${name}-card-${index}`, role: "bot", kind: "options", at: base + 60_000 + index * 30_000,
      card: { title: "", subtitle: "", options: ["Allow", "Deny"], requestId: `${name}-request-${index}`, requestType: "permission", ...card },
    })),
    ...(after ? [{ id: `${name}-done`, role: "bot" as const, kind: "text" as const, text: after, at: base + 900_000, turnTerminal: true }] : []),
  ];
}

const drive = (card: Partial<OptionCardData> = {}): Partial<OptionCardData> => ({
  title: "Share a file", subtitle: "Share “Supplier prices 2027” with anyone who has the link", tool: "googledrive/drive_set_public_access",
  outboundRequest: { tool: "googledrive/drive_set_public_access", app: "Google Drive" },
  appAction: { app: "Google Drive", action: "Set public access", target: "Supplier prices 2027", share: { anyoneWithLink: true } }, held: WHY, stoppedBy: "second-ai", ruleOffer: RULE, ...card,
});
const notion = (card: Partial<OptionCardData> = {}): Partial<OptionCardData> => ({
  title: "Delete pages", subtitle: "Delete 12 pages in “Old drafts”.", tool: "notion/delete_pages",
  appAction: { app: "Notion", action: "Delete 12 pages in “Old drafts”." },
  held: "Paused by your Ask first rule: Deleting things", stoppedBy: "your-rule", askFirstRule: "Deleting things", ...card,
});
const gmail = (card: Partial<OptionCardData> = {}): Partial<OptionCardData> => ({
  title: "Send an email", subtitle: "To sam@example.com: “Thursday works, see you at ten.”", tool: "gmail/gmail_send_email",
  outboundRequest: { tool: "gmail/gmail_send_email", app: "Gmail" }, ...card,
});

const sent = (card: Partial<OptionCardData>): Partial<OptionCardData> => ({
  title: "Approval needed", subtitle: JSON.stringify({ to: "sam@example.com", subject: "Thursday", body: "Thursday works, see you at ten." }), options: [], tool: "gmail/gmail_send_email",
  actionKind: "app-send", appAction: { app: "Gmail", action: "Send email", target: "sam@example.com" }, answered: "allow", autoApplied: true, ...card,
});

const LOOKS: Array<Omit<GalleryScenario, "unfolded">> = [
  { id: "stopped", title: "A step the second AI stopped, waiting", messages: () => chat("stopped", "Get the supplier prices ready for Dana.", [drive()]) },
  { id: "stopped-long-reason", title: "A step the second AI stopped with a very long reason, waiting", messages: () => chat("stopped-long-reason", "Get the supplier prices ready for Dana.", [drive({ held: `The second AI stopped this: ${"the person asked for prices for Dana only, and a public link reaches everyone. ".repeat(12)}` })]) },
  { id: "own-rule", title: "A step paused by the person's own Ask first rule, waiting", messages: () => chat("own-rule", "Tidy up my Notion.", [notion()]) },
  { id: "unchecked", title: "A step the second AI couldn't check, waiting", messages: () => chat("unchecked", "Get the supplier prices ready for Dana.", [drive({ held: "The second AI couldn't check this, so it asks you.", stoppedBy: "unchecked", ruleOffer: undefined })]) },
  { id: "routine-waiting", title: "A card in a routine, waiting until a time", messages: () => chat("routine-waiting", "Every Friday: tidy the shared folder.", [drive({ waitsUntil: base + 30 * 60_000 })]) },
  { id: "supervised", title: "A bot that asks before every change wants to send", messages: () => chat("supervised", "Tell Sam Thursday works.", [gmail()]) },
  {
    id: "answered", title: "After the answer: allowed once, rule saved, rule taken back, denied, ran out in a routine",
    messages: () => chat("answered", "Get the supplier prices ready for Dana.", [
      drive({ answered: "allow" }),
      drive({ answered: "allow", ruleSaved: { rule: RULE } }),
      drive({ answered: "allow", ruleSaved: { rule: RULE, undone: true } }),
      drive({ answered: "deny" }),
      drive({ answered: "deny", dismissed: true, expired: true }),
    ], "That's everything."),
  },
  {
    id: "under-rule", title: "Sent without a card: under a Never ask rule, and with Full access",
    messages: () => chat("under-rule", "Tell Sam Thursday works.", [
      sent({ underRule: "Replying to Sam" }),
      sent({}),
    ], "Sent."),
  },
];

export const PERMISSION_LOOK_SCENARIOS: GalleryScenario[] = LOOKS.flatMap(({ id, title, messages }) => [
  { id: `permission-${id}`, title, messages },
  ...(id === "answered" || id === "under-rule" ? [{ id: `permission-${id}-open`, title: `${title}, each one opened`, messages, unfolded: true }] : []),
]);
