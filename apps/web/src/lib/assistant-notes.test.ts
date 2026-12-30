import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const f = vi.hoisted(() => ({ api: vi.fn(), runBotMove: vi.fn(), copy: vi.fn() }));
vi.mock("@/state/store", () => ({ api: f.api }));
vi.mock("./bot-move", () => ({ runBotMove: f.runBotMove }));
vi.mock("./copy-text", () => ({ copyText: f.copy }));
vi.mock("./own-profile", () => ({ saveTeamProfile: vi.fn() }));
import { setLocale } from "@/lib/i18n";
import type { Action } from "@/state/store";
import { NOTES_FORMAT } from "../../../../packages/shared/assistant-notes";
import { GrokImportError, grokMovePlan, readBot } from "../../../../packages/shared/grok-import";
import {
  aboutMeSaver, bringOfferedNotesIn, copyNotesPrompt, dismissNotesOffer, importNotes, notesOffer, looksLikeNotes, notesErrorLine, notesInFiles, notesOutcomeLine, notesWaiting, notesWatch, REMIND_AFTER_MS, scheduleNotesReminder, stopWaiting,
  takeNotesFromDownloads, WATCH_FOR_MS,
} from "./assistant-notes";

const memoryStorage = () => {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, String(v)), removeItem: (k: string) => void values.delete(k) };
};
const notes = (extra: Record<string, unknown> = {}) => `\`\`\`json\n${JSON.stringify({
  format: NOTES_FORMAT, version: 1, from: "Claude", about_me: ["Name is Sam."], instructions: "Be brief.", memories: ["Bakery launch in March."],
  bots: [{ name: "Recipe helper", instructions: "Scale recipes." }], ...extra,
})}\n\`\`\``;

function notesLibrary() {
  const kept = new Map<string, string[]>();
  const answer = (path: string, init?: { method?: string; body?: string }): { added: number } | null => {
    const bot = /^\/api\/bots\/(\w+)\/library\/notes$/.exec(path)?.[1];
    if (!bot || init?.method !== "POST") return null;
    const body = JSON.parse(init.body!) as { path: string; text: string };
    const key = `${bot}:${body.path}`;
    const lines = kept.get(key) ?? [];
    const fresh = body.text.split("\n").filter((line) => line.trim() && !line.startsWith("#") && !lines.includes(line));
    kept.set(key, [...lines, ...fresh]);
    return { added: fresh.length };
  };
  return { kept, answer };
}

beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("localStorage", memoryStorage());
  f.api.mockReset();
  f.runBotMove.mockReset();
  f.copy.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("waiting for notes from another AI", () => {
  it("starts on a copy, keeps its first start on a second copy, and stops", async () => {
    f.copy.mockResolvedValue("copied");
    expect(await copyNotesPrompt(1_000)).toBe(true);
    expect(await copyNotesPrompt(9_000)).toBe(true);
    expect(notesWaiting()).toEqual({ since: 1_000 });
    stopWaiting();
    expect(notesWaiting()).toBeNull();
    f.copy.mockResolvedValue("failed");
    expect(await copyNotesPrompt()).toBe(false);
    expect(notesWaiting(), "nothing to wait for when the copy failed").toBeNull();
  });

  it("reminds once, 15 minutes after the copy, only while still waiting", async () => {
    vi.useFakeTimers();
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt(Date.now());
    const show = vi.fn();
    scheduleNotesReminder(show);
    vi.advanceTimersByTime(REMIND_AFTER_MS - 1);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledOnce();
    scheduleNotesReminder(show);
    vi.advanceTimersByTime(REMIND_AFTER_MS * 2);
    expect(show, "never a second time").toHaveBeenCalledOnce();
  });

  it("doesn't remind late for a copy made before the app was closed, or after the notes came", async () => {
    vi.useFakeTimers();
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt(Date.now() - REMIND_AFTER_MS * 4);
    const show = vi.fn();
    scheduleNotesReminder(show);
    vi.advanceTimersByTime(REMIND_AFTER_MS);
    expect(show).not.toHaveBeenCalled();
    stopWaiting();
    await copyNotesPrompt(Date.now());
    scheduleNotesReminder(show);
    stopWaiting();
    vi.advanceTimersByTime(REMIND_AFTER_MS);
    expect(show).not.toHaveBeenCalled();
  });
});

describe("facts the moved bots knew about the person", () => {
  it("read as one list in About me, however many bots from one app knew them", async () => {
    f.api.mockImplementation(async (_path: string, init?: { body?: string }) => ({ profile: JSON.parse(init!.body!).profile }));
    const save = aboutMeSaver({ aboutMe: "I run a studio.", dispatch: vi.fn() });
    await save(["Name: Priya Lennox", "Time zone: Europe/London"], "Grok Bot");
    await save(["Name: Priya Lennox", "Wants briefs under 600 words"], "Grok Bot");
    await save(["Prefers UK spelling"], "Grok Bot");
    const about = JSON.parse(f.api.mock.calls.at(-1)![1].body).profile.aboutMe as string;
    expect(about.split("\n\n"), "the person's own words, then one list").toHaveLength(2);
    expect(about.match(/learned by Grok Bot/g)).toHaveLength(4);
  });

  it("are handed back to the bot when About me is full", async () => {
    const save = aboutMeSaver({ aboutMe: "x".repeat(23_990), dispatch: vi.fn() });
    expect(await save(["Name: Priya Lennox"], "Grok Bot")).toEqual({ noRoomFor: ["Name: Priya Lennox"] });
  });

  it("have the same room after a save that failed", async () => {
    const facts = Array.from({ length: 40 }, (_, i) => `Fact number ${i} about the bakery`);
    const save = aboutMeSaver({ aboutMe: "", dispatch: vi.fn() });
    f.api.mockRejectedValueOnce(new Error("offline"));
    await expect(save(facts, "Grok Bot")).rejects.toThrow("offline");
    f.api.mockResolvedValue({ profile: {} });
    expect(await save(facts, "Grok Bot")).toEqual({ noRoomFor: [] });
  });

  it("are handed back past the 40 one move may add, each either in About me or with the bot, never both", async () => {
    let about = "";
    f.api.mockImplementation(async (_path: string, init?: { body?: string }) => ({ profile: { aboutMe: about = JSON.parse(init!.body!).profile.aboutMe as string } }));
    const save = aboutMeSaver({ aboutMe: "", dispatch: vi.fn() });
    const facts = Array.from({ length: 45 }, (_, i) => `Fact number ${i} about the bakery`);
    expect(await save(facts.slice(0, 25), "Grok Bot")).toEqual({ noRoomFor: [] });
    expect(await save(facts.slice(25), "Grok Bot")).toEqual({ noRoomFor: facts.slice(40) });
    expect(about.split("\n").map((line) => line.split(" · ").at(-1))).toEqual(facts.slice(0, 40));
  });
});

describe("bringing notes in", () => {
  it("puts facts and instructions in About me, memories in the first bot's memory, and makes a bot for each of its own", async () => {
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt();
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      if (path === "/api/mcp/servers") return { servers: [] };
      return library.answer(path, init) ?? { ok: true };
    });
    f.runBotMove.mockResolvedValue([{ report: { bots: [{ id: "r" }], failed: [] } }]);
    const dispatch = vi.fn();
    const outcome = await importNotes(`Here you go:\n${notes()}`, { bots: [], aboutMe: "I bake.", firstBotId: "tako", dispatch });
    const about = JSON.parse(f.api.mock.calls.find(([path]) => path === "/api/config")![1].body).profile.aboutMe;
    expect(about).toMatch(/^I bake\.\n\n- \d{4}-\d{2}-\d{2} · learned by Claude · Name is Sam\./);
    expect(about).toContain("Be brief.");
    expect(library.kept.get("tako:memory/notes-from-claude.md")).toEqual(["- Bakery launch in March."]);
    expect(f.runBotMove.mock.calls[0]![0].apps[0].preview.plans.map((plan: { name: string }) => plan.name)).toEqual(["Recipe helper"]);
    expect(dispatch).toHaveBeenCalledWith({ type: "profileSaved", profile: { aboutMe: about } });
    expect(notesOutcomeLine(outcome)).toBe("Brought in from Claude: 2 things about you, 1 memory, and 1 bot.");
    expect(notesWaiting(), "the waiting ends once they came in").toBeNull();
  });

  it("keeps open threads in the first bot's notes, adds a later part's memories to the bot an earlier part made, and says so in its chat", async () => {
    const recipe = { name: "Recipe helper", instructions: "", memories: ["Sam bakes sourdough."] };
    const packageId = grokMovePlan(readBot({ name: "Recipe helper", instructions: "Scale recipes." }), { from: { name: "Claude", key: "claude" } }).packageId;
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      if (path === "/api/mcp/servers") return { servers: [] };
      return library.answer(path, init) ?? { ok: true };
    });
    f.runBotMove.mockResolvedValue([{ report: { bots: [], failed: [] } }]);
    const part2 = notes({ version: 2, about_me: { basics: ["Name is Sam."] }, memories: [], open_threads: ["Pick a payment provider."], bots: [recipe] });
    const outcome = await importNotes(part2, {
      bots: [{ id: "recipe", name: "Recipe helper", installedPackage: { id: packageId } } as never], aboutMe: "", firstBotId: "tako", dispatch: vi.fn(),
    });
    expect(library.kept.get("tako:memory/open-threads-from-claude.md")).toContain("- Pick a payment provider.");
    expect(library.kept.get("recipe:memory/notes-from-claude.md"), "the bot from part 1 gets part 2's memories").toContain("- Sam bakes sourdough.");
    expect(outcome).toMatchObject({ threads: 1, joined: 1, bots: 0 });
    expect(notesOutcomeLine(outcome)).toBe("Brought in from Claude: 2 things about you, 1 open thread, and 1 bot already here, with more.");
    await vi.waitFor(() => expect(f.api).toHaveBeenCalledWith("/api/bots/tako/import-note", expect.objectContaining({ method: "POST" })));
    const said = f.api.mock.calls.filter(([path]) => path === "/api/bots/tako/import-note").map(([, init]) => JSON.parse(init.body));
    expect(said[0], "first it says it got them").toEqual({ from: ["Claude"], start: true });
    const note = said.at(-1);
    expect(note).toMatchObject({ from: ["Claude"], facts: 2, threads: 1, joined: 1 });
  });

  it("answers its own \"setting up\" note when nothing in the notes was new, and says when they were cut off", async () => {
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      return library.answer(path, init) ?? { ok: true };
    });
    const said = () => f.api.mock.calls.filter(([path]) => path === "/api/bots/tako/import-note").map(([, init]) => JSON.parse(init.body));
    let about = "";
    const context = () => ({ bots: [], aboutMe: about, firstBotId: "tako", dispatch: (action: Action) => { if (action.type === "profileSaved") about = action.profile.aboutMe ?? about; } });
    const text = notes({ bots: [] });
    await importNotes(text, context());
    f.api.mockClear();
    const again = await importNotes(text, context());
    expect(notesOutcomeLine(again)).toBe("Nothing new from Claude. It was all here already.");
    expect(said()).toEqual([{ from: ["Claude"], start: true }, expect.objectContaining({ from: ["Claude"], nothingNew: true, failed: false })]);
    f.api.mockClear();
    const cut = `\`\`\`json\n{"format":"${NOTES_FORMAT}","version":1,"from":"Gemini","memories":["Bakes on Sundays.","Grows tomatoes."],"about_me":["Name is Sa`;
    expect((await importNotes(cut, context())).partial).toBe(true);
    expect(said().at(-1)).toMatchObject({ from: ["Gemini"], memories: 2, partial: true });
  });

  it("takes the same notes pasted twice at once as one import", async () => {
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      if (path === "/api/mcp/servers") return { servers: [] };
      return library.answer(path, init) ?? { ok: true };
    });
    f.runBotMove.mockImplementation(async () => [{ report: { bots: [{ id: "r", name: "Recipe helper", routines: 0 }], failed: [] } }]);
    const context = { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() };
    const [first, second] = await Promise.all([importNotes(notes(), context), importNotes(notes(), context, { via: "drop" })]);
    expect(second).toBe(first);
    expect(f.runBotMove).toHaveBeenCalledOnce();
    expect(f.api.mock.calls.filter(([path, init]) => path === "/api/bots/tako/import-note" && JSON.parse(init.body).start)).toHaveLength(1);
    await importNotes(notes(), context);
    expect(f.runBotMove, "once it is done, the same notes may come in again").toHaveBeenCalledTimes(2);
  });

  it("keeps About me's long facts, and those past its share, word for word in the first bot's memory, and says so", async () => {
    const syllables = ["ka", "lo", "mi", "ren", "tu", "vash", "or", "bel", "quin", "sa", "dro", "pel", "nix", "gru", "fen", "hol", "zar", "wim", "ju", "po"];
    const word = (n: number) => `${syllables[n % 20]}${syllables[Math.floor(n / 20) % 20]}${syllables[Math.floor(n / 400) % 20]}`;
    const words = (from: number, count: number) => Array.from({ length: count }, (_, k) => word(from * 37 + k * 11)).join(" ");
    const short = Array.from({ length: 82 }, (_, i) => `Fact ${i}: ${words(i, 6)}.`);
    const long = Array.from({ length: 10 }, (_, i) => `Long fact ${i}: ${words(500 + i * 13, 70)}.`);
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      return library.answer(path, init) ?? { ok: true };
    });
    const outcome = await importNotes(notes({ about_me: [...long, ...short], instructions: "", bots: [] }), { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() });
    expect(library.kept.get("tako:memory/about-you-from-claude.md")).toEqual(expect.arrayContaining([...long, ...short.slice(-2)].map((fact) => `- ${fact}`)));
    expect(outcome).toMatchObject({ facts: 80, aboutInMemory: 12 });
    expect(notesOutcomeLine(outcome)).toBe("Brought in from Claude: 80 things about you, 12 more things about you, kept in memory, and 1 memory.");
    const note = JSON.parse(f.api.mock.calls.findLast(([path]) => path === "/api/bots/tako/import-note")![1].body);
    expect(note).toMatchObject({ facts: 80, aboutInMemory: 12 });
  });

  it("keeps a fact a full About me has no room for in the first bot's memory, and leaves About me as it was", async () => {
    const library = notesLibrary();
    let aboutMe = "x".repeat(23_990);
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: { aboutMe: aboutMe = JSON.parse(init!.body!).profile.aboutMe as string } };
      return library.answer(path, init) ?? { ok: true };
    });
    const outcome = await importNotes(notes({ instructions: "", bots: [] }), { bots: [], aboutMe, firstBotId: "tako", dispatch: vi.fn() });
    expect(library.kept.get("tako:memory/about-you-from-claude.md")).toEqual(["- Name is Sam."]);
    expect(aboutMe).toBe("x".repeat(23_990));
    expect(outcome).toMatchObject({ facts: 0, aboutInMemory: 1 });
  });

  it("brings in every long memory, however many requests that takes", async () => {
    const memories = Array.from({ length: 15 }, (_, i) => `Passage ${i}: ${Array.from({ length: 380 }, (_, k) => `story${i}x${k}`).join(" ")}`);
    const held: string[] = [];
    f.api.mockImplementation(async (path: string, init?: { body?: string }) => {
      if (path !== "/api/bots/tako/library/held") return { ok: true };
      const { chunks } = JSON.parse(init!.body!) as { chunks: string[] };
      if (chunks.length > 10) throw new Error("too many");
      held.push(...chunks);
      return { ok: true };
    });
    await importNotes(notes({ about_me: [], instructions: "", bots: [], memories }), { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() });
    expect(held.length).toBeGreaterThan(10);
    const words = held.join(" ").split(/\s+/);
    expect(memories.join(" ").split(/\s+/).filter((word) => !words.includes(word))).toEqual([]);
  });

  it("makes the person's own routines real, paused routines and their skills switched-off skills of the first bot, once", async () => {
    const routines: Array<Record<string, unknown>> = [];
    const skills: Array<{ name: string }> = [];
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      if (path === "/api/routines" && init?.method === "POST") { routines.push({ ...JSON.parse(init.body!), id: `r${routines.length}` }); return { routine: {} }; }
      if (path === "/api/routines") return { routines };
      if (path === "/api/bots/tako/skills") return { skills };
      if (path === "/api/bots/tako/skill-template") { skills.push({ name: JSON.parse(init!.body!).name }); return { installed: {} }; }
      return library.answer(path, init) ?? { ok: true };
    });
    const md = [
      "---", "format: tako-notes", "version: 3", "from: Gemini", "---", "",
      "# Routines", "## Morning brief", "- Cron: 0 8 * * 1-5", "- Time zone: Europe/Lisbon", "~~~text", "Summarize my inbox.", "~~~",
      "## Someday", "- Schedule: whenever it rains", "~~~text", "Tell me to take an umbrella.", "~~~",
      "# Skills", "## Tone check", "- When to use: before I send an email", "~~~text", "Flag anything curt.", "~~~", "", "END OF TAKO NOTES",
    ].join("\n");
    const context = { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() };
    const outcome = await importNotes(md, context);
    expect(routines).toEqual([{ id: "r0", botId: "tako", name: "Morning brief", prompt: "Summarize my inbox.", enabled: false, schedule: { type: "cron", expression: "0 8 * * 1-5", timeZone: "Europe/Lisbon" } }]);
    const skill = JSON.parse(f.api.mock.calls.find(([path]) => path === "/api/bots/tako/skill-template")![1].body);
    expect(skill).toMatchObject({ name: "tone-check", description: "before I send an email", enabled: false, source: "notes from Gemini" });
    expect(skill.text).toContain("Flag anything curt.");
    expect(outcome).toMatchObject({ routines: 1, skills: 1, threads: 1 });
    expect(notesOutcomeLine(outcome)).toBe("Brought in from Gemini: 1 open thread, 1 paused routine, and 1 skill.");
    const again = await importNotes(md, context);
    expect(routines, "the same file twice makes nothing twice").toHaveLength(1);
    expect(skills).toHaveLength(1);
    expect(again).toMatchObject({ routines: 1, skills: 0 });
  });

  it("stops at what it could not read there, names it, and adds nothing a second time", async () => {
    const library = notesLibrary();
    const added: string[] = [];
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      if (path === "/api/routines" && init?.method === "POST") { added.push(path); return { routine: {} }; }
      if (path === "/api/routines" || path === "/api/mcp/servers") throw new TypeError("Failed to fetch");
      return library.answer(path, init) ?? { ok: true };
    });
    const recurring = [{ name: "Morning brief", instruction: "Summarize my inbox.", schedule_cron: "0 8 * * *" }];
    const outcome = await importNotes(notes({ version: 2, about_me: { basics: ["Name is Sam."] }, instructions: "", recurring_tasks: recurring }), { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() });
    expect(added).toEqual([]);
    expect(f.runBotMove).not.toHaveBeenCalled();
    expect(notesOutcomeLine(outcome)).toBe("Brought in from Claude: 1 thing about you and 1 memory. Couldn't bring in Morning brief and Recipe helper.");
  });

  const onlyASkill = (words: string) => ["---", "format: tako-notes", "version: 3", "from: Gemini", "---", "", "# Skills", "## Tone check", "- When to use: before I send an email", "~~~text", words, "~~~", "", "END OF TAKO NOTES"].join("\n");

  it.each([
    ["the server refuses it", "Flag anything curt.", true],
    ["it is too large", "Flag anything curt. ".repeat(20_000), false],
  ])("names a skill that didn't come in, in the line and in the bot's note, and never calls it already here: %s", async (_name, words, isRefused) => {
    f.api.mockImplementation(async (path: string) => {
      if (isRefused && path === "/api/bots/tako/skill-template") throw new Error("no room");
      return path === "/api/bots/tako/skills" ? { skills: [] } : { ok: true };
    });
    const outcome = await importNotes(onlyASkill(words), { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() });
    expect(notesOutcomeLine(outcome)).toBe("Couldn't bring in Tone check.");
    const sent = f.api.mock.calls.filter(([path]) => path === "/api/bots/tako/import-note").map(([, init]) => JSON.parse(init.body));
    expect(sent.at(-1)).toMatchObject({ notIn: ["Tone check"], nothingNew: true });
  });

  it("brings in a skill named in Japanese beside another one, and knows it again", async () => {
    const skills: Array<{ name: string; description: string }> = [{ name: "skill", description: "旅行の前に" }];
    f.api.mockImplementation(async (path: string, init?: { body?: string }) => {
      if (path === "/api/bots/tako/skill-template") skills.push({ ...JSON.parse(init!.body!), name: "skill-2" });
      return path === "/api/bots/tako/skills" ? { skills } : { ok: true };
    });
    const bring = async () => notesOutcomeLine(await importNotes(onlyASkill("短くする。").replace("Tone check", "文章の確認"), { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() }));
    expect(await bring()).toBe("Brought in from Gemini: 1 skill.");
    expect(await bring()).toBe("Nothing new from Gemini. It was all here already.");
  });

  it("calls a skill that is here already just that", async () => {
    f.api.mockImplementation(async (path: string) => (path === "/api/bots/tako/skills" ? { skills: [{ name: "tone-check" }] } : { ok: true }));
    const outcome = await importNotes(onlyASkill("Flag anything curt."), { bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() });
    expect(notesOutcomeLine(outcome)).toBe("Nothing new from Gemini. It was all here already.");
  });

  it("says what went wrong in plain words, and what a cut-off paste still brought", async () => {
    expect(notesErrorLine(new GrokImportError("cutOff"))).toBe("That answer looks cut off. Ask for the rest in the same shape, then paste it too.");
    expect(notesErrorLine(new Error("boom"))).toBe("Couldn't bring in your notes. Try pasting them again.");
    expect(notesOutcomeLine({ from: "Gemini", facts: 0, memories: 0, bots: 0, failed: [], partial: true }))
      .toBe("Nothing new from Gemini. It was all here already. The end was cut off. Ask for the rest and paste it here too.");
  });

  it("does not call notes already here when they could not be saved", () => {
    expect(notesOutcomeLine({ from: "Gemini", facts: 0, memories: 0, bots: 0, failed: [], lost: ["about"], partial: false })).not.toContain("here already");
    expect(notesOutcomeLine({ from: "Gemini", facts: 0, memories: 0, bots: 0, failed: ["Milo"], partial: false })).not.toContain("here already");
  });

  it("finds notes among dropped files, skipping other kinds and other text", async () => {
    const file = (name: string, text: string) => ({ name, size: text.length, text: async () => text });
    expect(await notesInFiles([file("photo.png", notes()), file("readme.md", "# hi {"), file("claude-notes.json", notes())]))
      .toEqual({ names: ["claude-notes.json"], text: notes() });
    expect(await notesInFiles([file("readme.md", "plain")])).toBeNull();
    const md = "---\nformat: tako-notes\nversion: 3\nfrom: Grok\n---\n\n# Memories\n- Likes tea\n\nEND OF TAKO NOTES\n";
    expect(looksLikeNotes(md)).toBe(true);
    expect(await notesInFiles([file("notes.md", "# my notes\n- nothing here"), file("tako-notes.md", md)])).toEqual({ names: ["tako-notes.md"], text: md });
  });
});

describe("the notes file in Downloads", () => {
  const context = () => ({ bots: [], aboutMe: "", firstBotId: "tako", dispatch: vi.fn() });
  const serve = (files: Array<{ name: string; modifiedAt: number; text: string }>) => {
    const library = notesLibrary();
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path.startsWith("/api/setup-import/notes?")) return { files };
      if (path === "/api/config") return { profile: JSON.parse(init!.body!).profile };
      if (path === "/api/mcp/servers") return { servers: [] };
      return library.answer(path, init) ?? { ok: true };
    });
  };

  it("is never looked for before the prompt was copied, then only from that moment", async () => {
    serve([]);
    expect(await takeNotesFromDownloads(context())).toBeNull();
    expect(f.api, "no copy, no look at Downloads").not.toHaveBeenCalled();
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt(5_000);
    await takeNotesFromDownloads(context(), 6_000);
    expect(f.api, "the first look also sees a file saved before the copy").toHaveBeenCalledWith("/api/setup-import/notes?since=1", expect.anything());
    f.api.mockClear();
    await takeNotesFromDownloads(context(), 7_000);
    expect(f.api).toHaveBeenCalledWith("/api/setup-import/notes?since=5000", expect.anything());
    f.api.mockClear();
    expect(await takeNotesFromDownloads(context(), 5_000 + WATCH_FOR_MS + 1), "the watch ends").toBeNull();
    expect(f.api).not.toHaveBeenCalled();
  });

  it("brings a new file in by itself, once, and the first bot says it found it in Downloads", async () => {
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt(1_000);
    f.runBotMove.mockResolvedValue([{ report: { bots: [], failed: [] } }]);
    serve([{ name: "tako-notes.json", modifiedAt: 2_000, text: notes({ bots: [] }) }]);
    const outcome = await takeNotesFromDownloads(context(), 3_000);
    expect(outcome).toMatchObject({ from: "Claude", memories: 1 });
    await vi.waitFor(() => expect(f.api).toHaveBeenCalledWith("/api/bots/tako/import-note", expect.anything()));
    expect(JSON.parse(f.api.mock.calls.findLast(([path]) => path === "/api/bots/tako/import-note")![1].body)).toMatchObject({ via: "downloads", from: ["Claude"] });
    expect(notesWatch()!.taken).toEqual(["tako-notes.json:2000"]);
    f.api.mockClear();
    expect(await takeNotesFromDownloads(context(), 4_000), "the same file never twice").toBeNull();
    expect(f.api.mock.calls.filter(([path]) => String(path).includes("/library/notes"))).toEqual([]);
  });

  it("offers a file saved before the prompt was copied, bringing it in only when asked, once", async () => {
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt(5_000);
    f.runBotMove.mockResolvedValue([{ report: { bots: [], failed: [] } }]);
    serve([{ name: "tako-notes.md", modifiedAt: 1_000, text: notes({ bots: [] }) }]);
    expect(await takeNotesFromDownloads(context(), 6_000), "not brought in by itself").toBeNull();
    expect(f.api.mock.calls.filter(([path]) => String(path).includes("/library/notes"))).toEqual([]);
    expect(notesOffer()).toMatchObject({ name: "tako-notes.md", modifiedAt: 1_000 });
    expect(await takeNotesFromDownloads(context(), 7_000)).toBeNull();
    const outcome = await bringOfferedNotesIn(context());
    expect(outcome).toMatchObject({ from: "Claude", memories: 1 });
    expect(notesOffer()).toBeNull();
    expect(notesWatch()!.taken).toEqual(["tako-notes.md:1000"]);
  });

  it("a file offered and turned down is not offered again", async () => {
    f.copy.mockResolvedValue("copied");
    await copyNotesPrompt(5_000);
    serve([{ name: "tako-notes.md", modifiedAt: 1_000, text: notes({ bots: [] }) }]);
    await takeNotesFromDownloads(context(), 6_000);
    dismissNotesOffer();
    expect(notesOffer()).toBeNull();
    await copyNotesPrompt(8_000);
    await takeNotesFromDownloads(context(), 9_000);
    expect(notesOffer()).toBeNull();
    expect(f.runBotMove).not.toHaveBeenCalled();
  });
});

