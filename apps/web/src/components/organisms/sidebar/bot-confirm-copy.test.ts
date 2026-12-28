// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { ConfirmDialogCard } from "@/components/molecules/ConfirmDialog";
import { setLocale } from "@/lib/i18n";
import { mounted } from "@/testing/mounted";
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

  it("offers a gentler way beside the destructive one when there is one, after Cancel", async () => {
    const page = await mounted(createElement(ConfirmDialogCard, {
      open: true, ...botConfirmCopy("delete", "Willow"), onCancel: vi.fn(), onConfirm: vi.fn(), alternative: { label: "Archive instead", onClick: vi.fn() },
    }));
    expect([...page.find("[role=alertdialog]").querySelectorAll("button")].map((button) => button.textContent)).toEqual(["Cancel", "Archive instead", "Delete"]);
  });
});
