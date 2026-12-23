import { describe, expect, it } from "vite-plus/test";
import { saysYes, yesSettles } from "./typed-yes.ts";
import type { OptionCardData } from "./wire.ts";

const card = (over: Partial<OptionCardData>): OptionCardData => ({ title: "Approval needed", subtitle: "ls", options: ["Allow", "Deny"], requestId: "r1", tool: "Bash", ...over });

describe("a typed yes", () => {
  it.each(["yes", "Yes.", " OK! ", "okay", "y", "yeah", "YEP", "allow"])("takes %j as a yes", (text) => {
    expect(saysYes(text, "en")).toBe(true);
  });

  it.each(["no", "yes but only the first one", "yes yes", "yes?", "yes, please", "", "."])("leaves %j an ordinary message", (text) => {
    expect(saysYes(text, "en")).toBe(false);
  });

  it("knows the yes of the app's language, and only that one beside English", () => {
    expect(saysYes("Sí", "es")).toBe(true);
    expect(saysYes("Sim!", "pt-BR")).toBe(true);
    expect(saysYes("はい。", "ja")).toBe(true);
    expect(saysYes("yes", "de")).toBe(true);
    expect(saysYes("ja", "en")).toBe(false);
  });
});

describe("what a typed yes may settle", () => {
  it("settles a command and an app request that wait", () => {
    expect(yesSettles(card({}))).toBe(true);
    expect(yesSettles(card({ tool: "mcp__calendar__create_event", appAction: { app: "Calendar", action: "Create event" } }))).toBe(true);
  });

  it.each([
    ["a purchase", card({ purchase: { merchant: "Acme", items: [], total: "$1.00" } })],
    ["an app call that buys", card({ tool: "mcp__shop__place_order" })],
    ["an email", card({ email: { app: "Gmail", to: ["sam@example.com"], subject: "Hi", body: "Hello" } })],
    ["a message shown for review", card({ messageReview: { app: "Slack", to: "#team", text: "Hello" } })],
    ["a question", card({ tool: undefined })],
    ["a question a tool asks", card({ tool: "x_search", requestType: "question", options: ["Use my X account", "Not now"], fixedOptions: true })],
    ["an answered request", card({ answered: "deny" })],
  ])("never settles %s", (_, asked) => {
    expect(yesSettles(asked)).toBe(false);
  });
});
