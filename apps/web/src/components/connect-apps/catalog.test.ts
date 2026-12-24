import { describe, expect, it } from "vite-plus/test";

import { listingEntry, nativeEntries } from "./native-entries";
import { byPopularity, categoryCounts, grokCategories, grokCategory, inCategory, matchRank, searchApps, type AppEntry, type Category } from "./catalog";

const app = (id: string, categories: Category[], kind: AppEntry["kind"] = "app", description = `${id} for your bots`): AppEntry =>
  ({ id, kind, label: id[0]!.toUpperCase() + id.slice(1), description, categories, icon: {} });

describe("Grok's categories over our catalog", () => {
  it("files our catalog's categories under Grok's", () => {
    expect(grokCategory("Developer tools")).toBe("code");
    expect(grokCategory("Files")).toBe("productivity");
    expect(grokCategory("Sales and CRM")).toBe("sales");
    expect(grokCategory("Analytics")).toBe("data");
    expect(grokCategory("Social")).toBe("marketing");
    expect(grokCategory("Communication")).toBe("communication");
    expect(grokCategory("Customer support")).toBe("support");
    expect(grokCategory("Payments & billing")).toBe("finance");
    expect(grokCategory("Artificial intelligence")).toBe("ai");
    expect(grokCategory("Model context protocol")).toBe("ai");
    expect(grokCategory("Gardening")).toBeNull();
    expect(grokCategories(["Files", "Productivity", "Gardening"])).toEqual(["productivity"]);
  });

  it("lists an app no category fits under Other, last, so the whole catalog shows", () => {
    expect(grokCategories(["Gardening"])).toEqual(["other"]);
    expect(grokCategories(undefined)).toEqual(["other"]);
    expect(categoryCounts([app("hackernews", ["other"]), app("linear", ["code"])])).toEqual([{ category: "code", count: 1 }, { category: "other", count: 1 }]);
  });

  it("counts the apps of each category that holds one, our own apps first inside it, then the popular ones", () => {
    const entries = [app("linear", ["code"]), app("asana", ["productivity"]), app("email", ["communication", "productivity"], "native")];
    expect(categoryCounts(entries)).toEqual([{ category: "communication", count: 1 }, { category: "productivity", count: 2 }, { category: "code", count: 1 }]);
    expect(inCategory(entries, "productivity").map((entry) => entry.id)).toEqual(["email", "asana"]);
    const mixed = [app("granola", ["productivity"], "remote"), ...entries];
    expect(inCategory(mixed, "productivity").map((entry) => entry.id)).toEqual(["email", "asana", "granola"]);
  });
});

describe("popular apps", () => {
  it("lead, best known first, and the rest keep their order", () => {
    const entries = [app("borneo", ["productivity"]), app("outlook", ["communication"]), app("asana", ["productivity"]), app("gmail", ["communication"]), app("attio", ["sales"])];
    expect(byPopularity(entries).map((entry) => entry.id)).toEqual(["gmail", "outlook", "asana", "borneo", "attio"]);
  });

  it("come first in a category, after our own", () => {
    const list = [app("borneo", ["productivity"]), app("own", ["productivity"], "native"), app("notion", ["productivity"]), app("googledrive", ["productivity"])];
    expect(inCategory(list, "productivity").map((entry) => entry.id)).toEqual(["own", "googledrive", "notion", "borneo"]);
  });
});

describe("search", () => {
  it("ranks a name's start, then a word, then its letters, then what an app does", () => {
    expect(matchRank("Google Drive", "goo")).toBe(0);
    expect(matchRank("Google Drive", "dri")).toBe(1);
    expect(matchRank("Airtable", "rta")).toBe(2);
    expect(matchRank("Granola", "go")).toBe(3);
    expect(matchRank("Slack", "zz")).toBeNull();
    const entries = [app("figma", ["design"], "app", "Design files for go-getters"), app("granola", ["productivity"]), app("google", ["productivity"])];
    expect(searchApps(entries, "go").map((entry) => entry.id)).toEqual(["google", "figma"]);
    expect(searchApps(entries, "gnl").map((entry) => entry.id), "letters in order, when nothing else fits").toEqual(["granola"]);
    expect(searchApps(entries, "   ")).toEqual([]);
  });

  it("finds an app by a whole word of what it does, never by letters scattered through it", () => {
    expect(matchRank("Store and autofill passwords with your vault", "whop", false)).toBeNull();
    expect(matchRank("Store and autofill passwords with your vault", "vault", false)).toBe(1);
    const entries = [app("whop", ["finance"]), app("_1password", ["credentials"], "app", "Store passwords with your vault, which helps on the go")];
    expect(searchApps(entries, "whop").map((entry) => entry.id)).toEqual(["whop"]);
    expect(searchApps(entries, "vault").map((entry) => entry.id)).toEqual(["_1password"]);
  });

  it("puts the well-known app and our own before others whose name fits as well", () => {
    const entries = [app("mailbluster", ["marketing"]), app("mailchimp", ["marketing"]), { ...app("gmail", ["communication"]), label: "Gmail" }, app("notes", ["other"], "app", "Mail your notes")];
    expect(searchApps(entries, "mail").map((entry) => entry.id)).toEqual(["gmail", "mailbluster", "mailchimp", "notes"]);
  });

  it("answers mail with the apps that reach a mailbox, before the ones that only have mail in their name", () => {
    const listed = [["emailoctopus", "EmailOctopus"], ["imap", "IMAP"], ["mailchimp", "Mailchimp"], ["outlook", "Microsoft Outlook"], ["smtp", "SMTP"]]
      .map(([id, label]) => listingEntry({ id: id!, label: label!, about: "", categories: ["communication"], ways: [], actions: 1 }));
    for (const query of ["mail", "email"]) {
      const found = searchApps([...nativeEntries(), ...listed], query).map((entry) => entry.id);
      expect(found[0], query).toBe("email");
      expect(new Set(found.slice(0, 5)), query).toEqual(new Set(["email", "gmail", "imap", "smtp", "outlook"]));
      expect(found, query).toContain("emailoctopus");
    }
  });

  it("lists every app that fits", () => {
    const many = Array.from({ length: 60 }, (_, index) => app(`app${index}`, ["code"]));
    expect(searchApps(many, "app")).toHaveLength(60);
  });
});
