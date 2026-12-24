import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { computerPermissions } from "./permissions.ts";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "computer-permissions-")); });
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); });

const refusal = (chat: string, turn = "turn-1", bot = "ada") => computerPermissions(dataDir).refusal({ bot, chat, turn });

describe("what the person decided about bots on this device", () => {
  it("counts for the one chat it was given in", () => {
    expect(refusal("letters")).toBe("ask");
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    expect(refusal("letters")).toBeNull();
    expect(refusal("letters", "turn-2")).toBeNull();
    expect(refusal("invoices")).toBe("ask");
    expect(computerPermissions(dataDir).bots()).toEqual([]);
  });

  it("counts in every chat of the bot when the person said always, and for no other bot", () => {
    computerPermissions(dataDir).allow("ada", "letters", "always");
    expect(refusal("invoices")).toBeNull();
    expect(refusal("invoices", "turn-1", "bo")).toBe("ask");
    expect(computerPermissions(dataDir).bots()).toEqual([{ botId: "ada", may: "always" }]);
  });

  it.each(["chat", "always"] as const)("ends with Stop for that turn and is asked again from the next one, after %s", (answer) => {
    computerPermissions(dataDir).allow("ada", "letters", answer);
    computerPermissions(dataDir).stop({ bot: "ada", chat: "letters", turn: "turn-1" }, "used");
    expect(refusal("letters", "turn-1")).toEqual({ stopped: "used" });
    expect(refusal("letters", "turn-2")).toBe("ask");
    expect(refusal("invoices")).toBe(answer === "always" ? null : "ask");
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    expect(refusal("letters", "turn-2")).toBeNull();
  });

  it.each([["ask", "ask"], ["never", "never"]] as const)("is taken back from every chat when the person sets the bot to %s", (may, refused) => {
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    computerPermissions(dataDir).allow("ada", "invoices", "always");
    computerPermissions(dataDir).change("ada", may);
    expect([refusal("letters"), refusal("invoices"), refusal("new")]).toEqual([refused, refused, refused]);
  });

  it("keeps a stopped turn stopped when the person then sets the bot to always", () => {
    computerPermissions(dataDir).allow("ada", "letters", "chat");
    computerPermissions(dataDir).stop({ bot: "ada", chat: "letters", turn: "turn-1" }, "pressed");
    computerPermissions(dataDir).change("ada", "always");
    expect(refusal("letters", "turn-1")).toEqual({ stopped: "pressed" });
    expect(refusal("invoices")).toBeNull();
  });
});
