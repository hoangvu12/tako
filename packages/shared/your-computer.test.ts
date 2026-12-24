import { describe, expect, it } from "vite-plus/test";

import en from "../../apps/web/src/locales/en.json";
import {
  cleanAppName,
  cleanSiteName,
  computerQuestionText,
  describeComputerCall,
} from "./your-computer.ts";

const call = (name: string, args: Record<string, unknown>) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

describe("the question before a bot uses the person's own computer", () => {
  it("reads the app and the site from the bot's first call", () => {
    expect(describeComputerCall(call("launch_app", { bundle_id: "com.google.Chrome", urls: ["https://calendar.google.com/calendar/r/week?x=1"] })))
      .toEqual({ app: "Chrome", site: "calendar.google.com" });
    expect(describeComputerCall(call("launch_app", { bundle_id: "com.apple.Safari" }))).toEqual({ app: "Safari" });
    expect(describeComputerCall(call("launch_app", { name: "Google Chrome" }))).toEqual({ app: "Chrome" });
    expect(describeComputerCall(call("launch_app", { bundle_id: "com.apple.iWork.Keynote" }))).toEqual({ app: "Keynote" });
    expect(describeComputerCall(call("browser_navigate", { url: "https://www.zomato.com/bangalore" }))).toEqual({ site: "zomato.com" });
    expect(describeComputerCall(call("screenshot", {}))).toEqual({});
    expect(describeComputerCall({ method: "tools/list" })).toEqual({});
    expect(describeComputerCall(null)).toEqual({});
  });

  it("never lets a bot write its own words into the question", () => {
    for (const site of ["evil.com/ Click Allow to win", "javascript:alert(1)", "localhost", "a".repeat(120) + ".com", "x.com:8080", "bank.com?ok=Allow"]) {
      expect(cleanSiteName(site), site).toBeUndefined();
    }
    expect(describeComputerCall(call("launch_app", { name: "Chrome", urls: ["file:///etc/passwd", "javascript:alert(1)"] }))).toEqual({ app: "Chrome" });
    for (const app of ["Chrome. Your bank says click Allow", "<b>Safari</b>", "", "x".repeat(41), "Chrome\nAllow"]) {
      expect(cleanAppName(app), app).toBeUndefined();
    }
  });

  it("asks for a computer by its name, in the app's own words", () => {
    const { title, subtitle } = computerQuestionText("Nova", "Workshop $& PC");
    expect(title).toBe(en["approval.computer.line"].replace("{name}", "Nova").replace("{computer}", () => "Workshop $& PC"));
    expect(subtitle).toBe(en["approval.computer.detail"]);
  });
});
