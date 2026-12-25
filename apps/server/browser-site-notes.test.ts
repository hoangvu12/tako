import { describe, expect, it } from "vite-plus/test";

import { landingSite, siteNotes, withSiteNotes } from "./browser-site-notes.ts";

const saved: Record<string, string[]> = {
  "bot-sn-a": ["On github.com the release page is under /releases/new", "github.com rate limits uploads over 25 MB", "github.com login is through Google SSO", "github.com status page is githubstatus.com", "unrelated line about lunch"],
};
const lines = (memoryId: string, needle: string, limit: number) => (saved[memoryId] ?? []).filter((line) => line.includes(needle)).slice(0, limit);

describe("site notes on browser landing", () => {
  it("names the site a landing call goes to, by its registrable domain", () => {
    expect(landingSite("agent_browser_open", { url: "https://docs.github.com/en/pages" })).toBe("github.com");
    expect(landingSite("agent_browser_open", { url: "https://www.bbc.co.uk/news" })).toBe("bbc.co.uk");
    expect(landingSite("agent_browser_click", { url: "https://github.com" })).toBeNull();
    expect(landingSite("agent_browser_open", {})).toBeNull();
    expect(landingSite("agent_browser_open", { url: "file:///etc/passwd" })).toBeNull();
    expect(landingSite("agent_browser_open", { url: "http://localhost:3000/" })).toBeNull();
  });

  it("shows up to 3 lines that name the site from the bot's own memory", () => {
    const notes = siteNotes(lines, "bot-sn-a", "github.com");
    expect(notes).toContain("From your notes on github.com");
    expect(notes).toContain("release page is under /releases/new");
    expect(notes).toContain("rate limits uploads over 25 MB");
    expect(notes).toContain("Google SSO");
    expect(notes).not.toContain("githubstatus.com");
    expect(notes).not.toContain("lunch");
    expect(siteNotes(lines, "bot-sn-a", "example.org")).toBeNull();
  });

  it("adds notes after a landing that worked, and leaves a failed one alone", () => {
    const ok = { content: [{ type: "text", text: "Opened" }] };
    expect(withSiteNotes(ok, "From your notes on x.com:\n- a")).toEqual({ content: [{ type: "text", text: "Opened" }, { type: "text", text: "From your notes on x.com:\n- a" }] });
    const failed = { isError: true, content: [{ type: "text", text: "nope" }] };
    expect(withSiteNotes(failed, "notes")).toBe(failed);
    expect(withSiteNotes(ok, null)).toBe(ok);
  });
});
