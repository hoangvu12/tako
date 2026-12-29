import { describe, expect, it } from "vite-plus/test";
import type { Message } from "@/state/store";
import { callView, exploreParts, foldDiff, formatDuration, formatTokens, groupCalls, lineDiff, resultLines, tallyCalls, webSources } from "./tool-call-view";

const json = (value: unknown) => JSON.stringify(value, null, 2);
const step = (id: string, tool: NonNullable<Message["tool"]>): Message => ({ id, role: "bot", kind: "activity", at: 1, tool });

describe("callView", () => {
  it("reads a command's purpose after its verb and keeps the whole line for the terminal", () => {
    const view = callView({ name: "Bash", ok: true, ms: 4_200, input: json({ command: "pnpm vitest run", description: "Run the elapsed time tests" }) });
    expect(view).toMatchObject({ kind: "command", state: "done", verb: "Ran", target: "the elapsed time tests", command: "pnpm vitest run", code: false });
    expect(callView({ name: "shell", summary: "ls -la" }, true)).toMatchObject({ kind: "command", state: "running", verb: "Running", target: "ls -la", code: true });
  });

  it("names the Device a run_command ran on, with the exact command as its target", () => {
    const input = json({ device: "Server A", command: "uname -a" });
    expect(callView({ name: "mcp__agents__run_command", ok: true, input })).toMatchObject({ kind: "command", verb: "Ran on Server A", target: "uname -a", code: true });
    expect(callView({ name: "agents_run_command", input }, true)).toMatchObject({ state: "running", verb: "Running on Server A" });
    expect(callView({ name: "shell_run_command", ok: true, input: json({ command: "ls" }) })).toMatchObject({ verb: "Ran", target: "ls" });
  });

  it("names a failed call in the past tense, like the others, its failure said beside it", () => {
    expect(callView({ name: "Edit", ok: false, input: json({ file_path: "/r/a.ts", old_string: "a", new_string: "b" }) })).toMatchObject({ state: "failed", verb: "Edited", target: "a.ts" });
  });

  it("gives a read its file and line range", () => {
    expect(callView({ name: "Read", ok: true, input: json({ file_path: "/r/src/NowCard.tsx", offset: 10, limit: 41 }) }).target).toBe("NowCard.tsx L10-50");
  });

  it("diffs an edit with removed lines first, and a new file as all added and numbered", () => {
    const edit = callView({ name: "Edit", ok: true, input: json({ file_path: "/r/a.ts", old_string: "one\ntwo", new_string: "one\n2\nthree" }) });
    expect(edit).toMatchObject({ added: 2, removed: 1, numbered: false });
    expect(edit.diff?.map((line) => line.type)).toEqual(["ctx", "del", "add", "add"]);
    expect(callView({ name: "Write", ok: true, input: json({ file_path: "/r/b.ts", content: "a\nb" }) })).toMatchObject({ verb: "Wrote", added: 2, removed: 0, numbered: true });
  });

  it("keeps changed lines that start with dashes or pluses, and leaves out a diff's file names", () => {
    const patch = "*** Begin Patch\n*** Update File: a.sql\n@@\n--- old note\n+++ counter\n+select 1;\n*** End Patch";
    expect(callView({ name: "apply_patch", ok: true, input: patch })).toMatchObject({ added: 2, removed: 1 });
    const unified = "--- a/a.sql\n+++ b/a.sql\n@@ -1 +1 @@\n--- old note\n+select 1;";
    expect(callView({ name: "apply_patch", ok: true, input: unified })).toMatchObject({ added: 1, removed: 1 });
  });

  it("keeps a change block's last lines when they look like file names, and names only the real files", () => {
    const unified = "--- a/a.sql\n+++ b/a.sql\n@@ -1,2 +1,2 @@\n select 1;\n--- old\n+++ new\n--- a/b.sql\n+++ b/b.sql\n@@ -4 +4 @@\n--- old\n+++ new";
    const view = callView({ name: "apply_patch", ok: true, input: unified });
    expect(view).toMatchObject({ added: 2, removed: 2 });
    const text = JSON.stringify(view);
    expect(text).toContain("-- old");
    expect(text).toContain("++ new");
    const uncounted = "--- a/a.sql\n+++ b/a.sql\n@@\n--- old\n+++ new\n@@\n--- older\n+++ newer\n--- a/b.sql\n+++ b/b.sql\n@@\n+select 1;";
    expect(callView({ name: "apply_patch", ok: true, input: uncounted })).toMatchObject({ added: 3, removed: 2 });
    const patch = "*** Begin Patch\n*** Update File: a.sql\n@@\n--- old\n+++ new\n*** End Patch";
    expect(callView({ name: "apply_patch", ok: true, input: patch })).toMatchObject({ target: "a.sql", added: 1, removed: 1 });
  });

  it("reads an apply_patch's files and counts", () => {
    const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-old\n+new\n+more\n*** End Patch";
    expect(callView({ name: "apply_patch", ok: true, input: patch })).toMatchObject({ kind: "edit", target: "a.ts", added: 2, removed: 1 });
  });

  it("says what a search looked for and where, and lists its hits without the count header", () => {
    expect(callView({ name: "Grep", ok: true, input: json({ pattern: "useTurnLive", path: "/r/src" }), output: "Found 2 files\na.ts\nb.ts" }))
      .toMatchObject({ kind: "search", target: "useTurnLive in src", code: true, results: ["a.ts", "b.ts"] });
    expect(resultLines("No files found")).toEqual([]);
  });

  it("leaves the steps out that a stopped list never reached", () => {
    const steps = [{ do: "press", name: "Add to cart" }, { do: "press", name: "Check out" }, { do: "press", name: "Pay" }];
    expect(callView({ name: "browser_control", ok: true, input: json({ steps }), output: '1 press "Add to cart": done\nStopped at a question that was not there before. Not run: the last 1 step.\nThe page shows: "Sure?"' }).target).toBe("Add to cart · Check out");
  });

  it("words a list of steps by what was pressed, typed and opened", () => {
    const control = (input: object, live = false) => callView({ name: "mcp__browser__control", ...(live ? {} : { ok: true }), input: json(input) }, live);
    expect(control({ steps: [{ do: "open", url: "https://shop.example/" }, { do: "wait", text: "Phones" }, { do: "press", name: "Add to cart" }] }))
      .toMatchObject({ kind: "browser", verb: "Used the browser", target: "shop.example · Add to cart" });
    expect(control({ window: "Game house", steps: [{ do: "press", name: "Switch account" }, { do: "press", name: "Play" }] }, true))
      .toMatchObject({ kind: "program", verb: "Using", target: "Game house · Switch account · Play" });
    expect(control({ steps: [{ do: "open", url: "back" }] })).toMatchObject({ verb: "Opened", target: "the page" });
    expect(control({ steps: [{ do: "read" }] })).toMatchObject({ kind: "look", verb: "Looked at", target: "the page" });
    expect(control({ window: "Game house", steps: [{ do: "open" }] })).toMatchObject({ verb: "Opened", target: "Game house" });
    expect(control({ steps: [{ do: "constructor" }] })).toMatchObject({ verb: "Used the browser", target: undefined });
    expect(callView({ name: "mcp__browser__control", ok: true, input: '{"window":"Game ho' })).toMatchObject({ kind: "program", verb: "Use the screen" });
  });

  it("says what was typed as the answer tells it, else only where", () => {
    const typing = { name: "mcp__browser__control", input: json({ steps: [{ do: "type", name: "Search", text: "«redacted 7 chars»" }] }) };
    const answer = '1 type "Search": done, typed "Kestrel"\nThe page shows: "2 results"';
    for (const output of [answer, JSON.stringify([{ type: "text", text: answer }], null, 2), `${JSON.stringify([{ type: "text", text: answer }], null, 2).slice(0, -12)}\n[… preview shortened]`]) {
      expect(callView({ ...typing, ok: true, output })).toMatchObject({ verb: "Typed", target: '"Kestrel"' });
    }
    expect(callView(typing, true)).toMatchObject({ verb: "Typing in", target: "Search" });
    expect(callView({ ...typing, ok: true, output: '1 type "Search": done' })).toMatchObject({ verb: "Typed in", target: "Search" });
  });

  it("names the job a bot used from memory, is learning, or could not save", () => {
    const control = { name: "mcp__browser__control" }, learn = json({ learn: { title: "Start a game", lists: 1, changes: {} } });
    expect(callView({ ...control, ok: true, input: json({ job: { name: "start-game-1f3a9c0e", fill: { account: "Kestrel" } } }) })).toMatchObject({ kind: "job", verb: "Used a job it knows", target: "Start game" });
    expect(callView({ ...control, ok: true, input: json({ job: { name: "start-game-1f3a9c0e" } }), output: JSON.stringify([{ type: "text", text: 'Job: "Start a game with an account"' }, { type: "text", text: "1 open: done" }], null, 2) }).target).toBe("Start a game with an account");
    expect(callView({ ...control, input: learn }, true)).toMatchObject({ kind: "job", verb: "Learning a job", target: "Start a game" });
    expect(callView({ ...control, ok: true, input: learn, output: 'Saved as the job "start-game-1f3a9c0e".' })).toMatchObject({ verb: "Learned a job", target: "Start a game" });
    expect(callView({ ...control, ok: true, input: learn, output: "Not saved: a step did not go through." })).toMatchObject({ verb: "Tried to learn a job", target: "Start a game" });
  });

  it("words browser steps by what they did", () => {
    expect(callView({ name: "mcp__tako-browser__agent_browser_open", ok: true, input: json({ url: "https://www.example.com/desk" }) })).toMatchObject({ kind: "browser", verb: "Went to", target: "example.com/desk" });
    expect(callView({ name: "agent_browser_fill", ok: true, input: json({ element: "ZIP", text: "94110" }) })).toMatchObject({ verb: "Typed", target: '"94110"' });
    expect(callView({ name: "agent_browser_click", ok: false, input: json({ element: "Add to cart" }) })).toMatchObject({ verb: "Clicked", target: "Add to cart", state: "failed" });
    expect(callView({ name: "agent_browser_screenshot", ok: true }).target).toBe("the page");
    expect(callView({ name: "agent_browser_wait_ms", input: json({ ms: 20_000 }) }, true)).toMatchObject({ verb: "Waiting for", target: "20s" });
    expect(callView({ name: "agent_browser_wait_for_load", ok: true }).target).toBe("the page");
  });

  it("falls back to the plain step words for a tool it has no verb for", () => {
    expect(callView({ name: "GITHUB_GET_A_COMMIT", ok: true })).toMatchObject({ kind: "tool", verb: "Get a commit", name: "GITHUB_GET_A_COMMIT" });
    expect(callView({ name: "Read" }).state).toBe("unknown");
  });

  it("says a memory recall read memory and a memory update changed it", () => {
    expect(callView({ name: "mcp__agents__recall_memory", ok: true, input: json({ query: "Asha birthday" }) })).toMatchObject({ kind: "memory", verb: "Recalled memory", target: "Asha birthday" });
    expect(callView({ name: "agents_recall_memory", input: json({ path: "/bot/person/asha" }) }, true)).toMatchObject({ verb: "Recalling memory", target: "/bot/person/asha" });
    expect(callView({ name: "mcp__agents__memory_update", ok: true, input: json({ fact: "Asha moved to Lisbon" }) })).toMatchObject({ verb: "Updated memory", target: "Asha moved to Lisbon" });
  });
});

describe("lineDiff and foldDiff", () => {
  it("folds long unchanged stretches around a change", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 10", "line ten");
    const folded = foldDiff(lineDiff(before, after));
    expect(folded[0]).toEqual({ type: "fold", text: "", count: 7 });
    expect(folded.filter((line) => line.type === "ctx")).toHaveLength(6);
    expect(folded.at(-1)).toEqual({ type: "fold", text: "", count: 6 });
  });
});

describe("groupCalls", () => {
  it("folds two or more reads and searches into one explored group, breaking on a command or a line", () => {
    const messages: Message[] = [
      step("a", { name: "Read", ok: true, input: json({ file_path: "/r/a.ts" }) }),
      step("b", { name: "Grep", ok: true, input: json({ pattern: "x" }) }),
      step("c", { name: "Bash", ok: true, input: json({ command: "ls" }) }),
      step("d", { name: "Read", ok: true, input: json({ file_path: "/r/d.ts" }) }),
      { id: "n", role: "bot", kind: "text", text: "Fixing it now.", at: 2 },
      step("e", { name: "Read", ok: false, input: json({ file_path: "/r/e.ts" }) }),
    ];
    const groups = groupCalls(messages, new Set());
    expect(groups.map((group) => group.kind)).toEqual(["explore", "call", "call", "note", "call"]);
    expect(groupCalls(messages, new Set(), { explore: false }).map((group) => group.kind)).toEqual(["call", "call", "call", "call", "note", "call"]);
    if (groups[0]!.kind !== "explore") throw new Error("expected a group");
    expect(exploreParts(groups[0]!.items.map((item) => item.view))).toBe("1 file, 1 search");
    expect(tallyCalls(messages, new Set())).toMatchObject({ steps: 5, failed: 1 });
  });
});

describe("formatting", () => {
  it("says durations and token counts briefly", () => {
    expect([formatDuration(840), formatDuration(4_230), formatDuration(11_200), formatDuration(65_000), formatDuration(undefined)]).toEqual(["840ms", "4.2s", "11s", "1m 05s", undefined]);
    expect([formatTokens(840), formatTokens(84_300), formatTokens(1_250_000)]).toEqual(["840", "84K", "1.3M"]);
    expect([999.7, 9_970, 59_600, 3_900_000].map(formatDuration)).toEqual(["1.0s", "10s", "1m 00s", "1h 05m"]);
    expect([999.7, 999_600].map(formatTokens)).toEqual(["1K", "1.0M"]);
  });
});

describe("webSources", () => {
  it("reads each page a search lists with the words before it as its title, once each", () => {
    const output = "1. Python 3.14 release notes\nhttps://docs.python.org/3.14/whatsnew/3.14.html\n2. What's new in Python 3.14 - Real Python\nhttps://realpython.com/python314/\nSee also https://docs.python.org/3.14/whatsnew/3.14.html.";
    expect(webSources(output)).toEqual([
      { url: "https://docs.python.org/3.14/whatsnew/3.14.html", host: "docs.python.org", title: "Python 3.14 release notes" },
      { url: "https://realpython.com/python314/", host: "realpython.com", title: "What's new in Python 3.14" },
    ]);
    expect(webSources("Links: [Rail times](https://rail.example.com/a)")?.map(({ url }) => url)).toEqual(["https://rail.example.com/a"]);
    expect(webSources("no links here")).toBeUndefined();
  });

  const answered = (links: object[]) => `Web search results for query: "friday trains"\n\nLinks: ${JSON.stringify(links)}\n\nTwo lines run on Friday.`;

  it("reads each page's own title from the list a search of Claude Code answers with", () => {
    const titles = ["Rail times", 'The "coast" line [2026]', 'Trains"},{"title":"x] \\ y', "Guide to https://rail.example.com/4"];
    const links = titles.map((title, index) => ({ title, url: `https://rail.example.com/${index + 1}` }));
    expect(webSources(answered(links))).toEqual(links.map((link) => ({ ...link, host: "rail.example.com" })));
  });

  it("keeps the pages before the place where such a list was cut off", () => {
    const whole = answered([{ title: "Rail times", url: "https://rail.example.com/a" }, { title: "Coast lines", url: "https://coast.example.org/friday" }]);
    for (const cut of ["https://coast.exa", "Coast li", '{"title":"Coast']) {
      expect(webSources(`${whole.slice(0, whole.indexOf(cut) + cut.length)}\n[… preview shortened]`), cut).toEqual([{ url: "https://rail.example.com/a", host: "rail.example.com", title: "Rail times" }]);
    }
  });

  it("gives a search its pages and a fetch the page it opened", () => {
    expect(callView({ name: "WebSearch", ok: true, input: json({ query: "x" }), output: "Docs\nhttps://www.example.org/a" }).sources).toEqual([{ url: "https://www.example.org/a", host: "example.org", title: "Docs" }]);
    expect(callView({ name: "WebFetch", ok: true, input: json({ url: "https://news.example.com/story" }) }).sources?.[0]?.host).toBe("news.example.com");
  });
});
