// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { sidebarBot as bot } from "@/testing/sidebar-page";
import { botConfirmCopy } from "./ArchivedBotsPanel";
import { currentArchivableBot } from "./SidebarBotWindows";

afterEach(() => setLocale("en"));

describe("archiving or deleting a bot", () => {
  it("looks at the bots as they are when the person answers, not when they were asked", () => {
    const other = bot("other");
    const renamed = bot("atlas", { name: "New name" });
    expect(currentArchivableBot([renamed, other], "atlas")).toBe(renamed);
    expect(currentArchivableBot([bot("atlas", { chiefOfStaff: true }), other], "atlas")).toBeUndefined();
    expect(currentArchivableBot([bot("atlas", { hidden: true }), other], "atlas")).toBeUndefined();
    expect(currentArchivableBot([bot("atlas")], "atlas")).toBeUndefined();
    expect(currentArchivableBot([other, bot("third")], "atlas")).toBeUndefined();
  });

  it("names the bot and says what happens to it", () => {
    expect(botConfirmCopy("archive", "Juniper")).toMatchObject({ title: "Archive Juniper?", confirmLabel: "Archive", tone: "neutral", body: expect.stringMatching(/archived bots/) });
    expect(botConfirmCopy("delete", "Willow")).toMatchObject({ title: "Delete Willow?", confirmLabel: "Delete", tone: "danger", body: "Its chats, memory, files and private desktop go too. This can't be undone." });
  });

  it("is asked in the person's language", () => {
    setLocale("pt-br");
    expect(botConfirmCopy("archive", "Juniper")).toMatchObject({ title: "Arquivar Juniper?", confirmLabel: "Arquivar" });
    setLocale("zh");
    expect(botConfirmCopy("delete", "Willow").title).toBe("删除 Willow？");
  });
});
