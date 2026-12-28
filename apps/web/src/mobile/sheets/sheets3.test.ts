import { describe, expect, it } from "vite-plus/test";
import type { NotificationLogEntry } from "../../../../../packages/shared/notification";
import { stackByOwner } from "./NotificationsSheet";
import { plainPreviewText } from "@/lib/plain-preview";
import { readableWorkspace, settingsIdentity } from "./SettingsSheet";
import { recedeStyle } from "../sheet/sheet-slide";

describe("settings header", () => {
  it("never shows a host and port, a URL or an IP as the subtitle", () => {
    for (const value of ["127.0.0.1:5331", "localhost", "192.168.1.4", "http://studio.local:8799", "[::1]:8799", "studio.local:8799"]) {
      expect(readableWorkspace(value)).toBeNull();
    }
    expect(readableWorkspace("Studio Mac")).toBe("Studio Mac");
  });

  it("says the person's name, then the computer it is connected to, or a plain phrase", () => {
    expect(settingsIdentity({ name: "Sam", identity: { kind: "computer", name: "Studio Mac" } })).toEqual({ title: "Sam", subtitle: "Connected to Studio Mac" });
    const plain = settingsIdentity({ identity: { kind: "computer", name: "127.0.0.1:5331" } });
    expect(plain.subtitle).not.toMatch(/\d+\.\d+|:\d+/);
    expect(settingsIdentity({ identity: { kind: "none" } }).subtitle).toBe("On your computer");
  });
});

describe("notifications", () => {
  const note = (id: string, botId: string, at: number, read = true): NotificationLogEntry => ({ id, botId, threadId: `t-${botId}`, title: `${botId} finished`, body: "", at, read } as NotificationLogEntry);

  it("stacks a bot's notes into one row, newest on top, unread if any is", () => {
    const stacks = stackByOwner([note("b", "tally", 3, false), note("c", "rivet", 2), note("a", "tally", 1)]);
    expect(stacks.map((stack) => [stack.latest.id, stack.entries.length, stack.unread])).toEqual([["b", 2, true], ["c", 1, false]]);
  });
});

describe("search snippets", () => {
  it("drops markdown marks, including unbalanced ones", () => {
    expect(plainPreviewText("the **launch** note**")).toBe("the launch note");
  });
});

describe("page behind a sheet", () => {
  it("steps back as the sheet rises and is untouched when closed", () => {
    expect(recedeStyle(0)).toBeNull();
    expect(recedeStyle(1)?.transform).toContain("scale(0.9300)");
    expect(recedeStyle(1)?.borderRadius).toBe("14.0px");
  });
});
