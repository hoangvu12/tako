import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { computerPermissions } from "./permissions.ts";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "computer-permissions-")); });
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); });

const refusal = (chat: string, turn = "turn-1", bot = "ada") => computerPermissions(dataDir).refusal({ bot, chat, turn });

describe("what the person decided about bots on this device", () => {
  it("starts on Ask every time, and one yes counts for the chat it was given in", () => {
    expect(computerPermissions(dataDir).may()).toBe("ask");
    expect(refusal("letters")).toBe("ask");
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    expect(refusal("letters")).toBeNull();
    expect(refusal("letters", "turn-2")).toBeNull();
    expect(refusal("invoices")).toBe("ask");
    expect(computerPermissions(dataDir).may()).toBe("ask");
  });

  it("counts for every bot in every chat when the person said always", () => {
    computerPermissions(dataDir).allow("ada", "letters", "always");
    expect(refusal("invoices")).toBeNull();
    expect(refusal("invoices", "turn-1", "bo")).toBeNull();
    expect(computerPermissions(dataDir).may()).toBe("always");
  });

  it.each([["chat", "ask"], ["always", null]] as const)("ends with Stop for that turn, and after %s the next one gets %s", (answer, next) => {
    computerPermissions(dataDir).allow("ada", "letters", answer);
    computerPermissions(dataDir).stop({ bot: "ada", chat: "letters", turn: "turn-1" }, "used");
    expect(refusal("letters", "turn-1")).toEqual({ stopped: "used" });
    expect(refusal("letters", "turn-2")).toBe(next);
    expect(refusal("invoices")).toBe(next);
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    expect(refusal("letters", "turn-2")).toBeNull();
  });

  it.each([["ask", "ask"], ["never", "never"]] as const)("is taken back from every chat and every bot when the person sets the computer to %s", (may, refused) => {
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    computerPermissions(dataDir).allow("bo", "invoices", "always");
    computerPermissions(dataDir).change(may);
    expect([refusal("letters"), refusal("invoices", "turn-1", "bo"), refusal("new")]).toEqual([refused, refused, refused]);
  });

  it("keeps a stopped turn stopped when the person then sets the computer to always", () => {
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    computerPermissions(dataDir).stop({ bot: "ada", chat: "letters", turn: "turn-1" }, "pressed");
    computerPermissions(dataDir).change("always");
    expect(refusal("letters", "turn-1")).toEqual({ stopped: "pressed" });
    expect(refusal("invoices")).toBeNull();
  });

  it("starts on Ask every time for every bot from a file the version before saved, whatever each bot and chat had", () => {
    writeFileSync(join(dataDir, "computer-use.json"), JSON.stringify({
      bots: { ada: "always", bo: "never" },
      chats: { letters: { bot: "ada", stopped: null } },
    }));
    expect(computerPermissions(dataDir).may()).toBe("ask");
    expect([refusal("letters"), refusal("invoices"), refusal("letters", "turn-1", "bo")]).toEqual(["ask", "ask", "ask"]);
  });
});
