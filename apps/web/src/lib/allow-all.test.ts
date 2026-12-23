import { afterEach, describe, expect, it } from "vite-plus/test";
import { pendingApprovals } from "@/components/PendingApproval";
import type { Message, OptionCardData } from "@/state/store";
import { allowAllCovers, allowAllNames } from "./allow-all";
import { setLocale } from "./i18n";

const ask = (id: string, card: Partial<OptionCardData>, over: Partial<Message> = {}): Message => ({
  id, role: "bot", kind: "options", at: 1,
  card: { title: "Approval needed", subtitle: "{}", options: ["Allow", "Deny"], requestId: id, tool: "mcp__app__write", ...card },
  ...over,
});
const inApp = (id: string, app: string, card: Partial<OptionCardData> = {}, over: Partial<Message> = {}) => ask(id, { appAction: { app, action: "Create event" }, ...card }, over);

function offeredOn(shownId: string, messages: Message[]) {
  const waiting = pendingApprovals(messages);
  return allowAllCovers(waiting.find(({ requestId }) => requestId === shownId)!, waiting);
}
const ids = (covered: ReturnType<typeof offeredOn>) => covered.map(({ requestId }) => requestId);

describe("Allow all", () => {
  afterEach(() => setLocale("en"));

  it("covers the app requests and leaves commands, sends and purchases to be asked one by one", () => {
    const waiting = [
      inApp("a", "Calendar"),
      ask("command", { tool: "Bash" }),
      inApp("b", "Calendar"),
      inApp("send", "Slack", { outboundRequest: { tool: "send", app: "Slack" } }),
      inApp("mail", "Mail", { send: { key: "k" } }),
      inApp("buy", "Shop", { tool: "mcp__shop__place_order" }),
    ];
    expect(ids(offeredOn("a", waiting))).toEqual(["a", "b"]);
    for (const alone of ["command", "send", "mail", "buy"]) expect(offeredOn(alone, waiting), alone).toEqual([]);
  });

  it("is not offered for one request", () => {
    expect(offeredOn("a", [inApp("a", "Calendar"), ask("command", { tool: "Bash" })])).toEqual([]);
  });

  it("keeps to one bot and one conversation", () => {
    const from = (botId: string, threadId: string): Partial<Message> => ({ inbox: { kind: "ask", from: { name: botId, botId }, origin: { botId, threadId, title: "" } } });
    const waiting = [
      inApp("a", "Calendar", {}, from("nova", "one")),
      inApp("b", "Calendar", {}, from("nova", "one")),
      inApp("elsewhere", "Calendar", {}, from("nova", "two")),
      inApp("other", "Calendar", {}, from("quill", "one")),
    ];
    expect(ids(offeredOn("a", waiting))).toEqual(["a", "b"]);
    expect(offeredOn("other", waiting)).toEqual([]);
  });

  it("says how many and which", () => {
    const names = (...apps: string[]) => allowAllNames(pendingApprovals(apps.map((app, index) => inApp(`r${index}`, app))));
    expect(names("Google Calendar", "Google Calendar")).toBe("Both Google Calendar requests");
    expect(names("Google Calendar", "Google Calendar", "Google Calendar")).toBe("All 3 Google Calendar requests");
    expect(names("Google Calendar", "Notion")).toBe("Both app requests");
    expect(names("Google Calendar", "Notion", "Notion")).toBe("All 3 app requests");
  });
});
