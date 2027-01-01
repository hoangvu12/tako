import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const KEY = "pretend-key-of-the-library";
const EVERY_MORNING = { day: "08:00", timeZone: "Europe/Lisbon" };

const fileWith = (name: string, { from = "Testing", bots }: { from?: string; bots: string[] }) => ({
  format: "tako.package", version: 1,
  package: {
    id: name.toLowerCase().replaceAll(" ", "-"), release: "1.0.0", name, tagline: name, summary: name, category: from,
    author: { name: "Ann" }, license: "MIT", outcomes: ["Help"], setupMinutes: 2, requirements: { apps: [], capabilities: [] },
    agents: bots.map((bot) => ({ key: bot.toLowerCase(), name: bot, soul: `You are ${bot}.`, appearance: { color: "cyan" } })),
    routines: bots.map((bot) => ({
      key: `${bot.toLowerCase()}-mornings`, name: `${bot}'s morning`, agent: bot.toLowerCase(), prompt: "Say good morning", runOn: "here",
      schedule: { type: "cron", expression: "0 8 * * *", timeZone: "Europe/Lisbon" }, durationMinutes: 30, enabledAfterInstall: false,
    })),
  },
});

const hasABotWithARoutine = async (name: string) => {
  const { person } = tako, bot = await person.makesBot(name, {});
  await person.makesRoutine(bot, `${name} waters the plants`, "Water the plants", EVERY_MORNING);
  return bot;
};

mappedTest("T-D2", ["D2.1-file"], async (step) => {
  const { person } = tako, mia = await hasABotWithARoutine("Mia");
  await person.asks("POST", "/api/mcp/servers", { name: "library", type: "http", url: "http://127.0.0.1:9/mcp", headers: { "X-Key": KEY } });
  await person.savesKey("Library", KEY, [mia]);

  await step("No key is inside a saved team", async () => {
    const { markdown } = await person.savesAsATeamFile([mia]);
    expect(markdown).toContain("Mia waters the plants");
    expect(markdown).not.toContain(KEY);
  });
});

mappedTest("T-D2", ["D2.1"], async (step) => {
  const { person } = tako;
  await hasABotWithARoutine("Scout");
  const before = await person.everythingAboutTheBots();

  await step("Broken off halfway, nothing of it is left behind", async () => {
    await tako.whileItCannotSaveIts("routines", async () => { await person.isRefused("POST", "/api/teams/import", fileWith("Harbour crew", { bots: ["Scout", "Quill"] })); });
    expect(await person.everythingAboutTheBots()).toEqual(before);
  });
  await step("Brought in, its bots are new ones beside the person's, its routines are paused and no app is connected", async () => {
    const { bots, routines } = await person.bringsInATeam(fileWith("Harbour crew", { bots: ["Scout", "Quill"] }));
    expect(bots).toMatchObject([{ name: "Scout 2", composio: false }, { name: "Quill", composio: false }]);
    expect(routines).toMatchObject([{ name: "Scout's morning", enabled: false }, { name: "Quill's morning", enabled: false }]);
    const after = await person.everythingAboutTheBots();
    expect(after.bots).toEqual(expect.arrayContaining(before.bots));
    expect(after.routines).toEqual(expect.arrayContaining(before.routines));
  });
});

mappedTest("T-Q2", ["Q2.1"], async (step) => {
  const { person } = tako;
  await hasABotWithARoutine("Kiln");
  const before = await person.everythingAboutTheBots(), moved = fileWith("From the old app", { from: "Imported", bots: ["Molty"] });

  await step("Brought in twice, the new bots stand there once, their routines are paused, and the bots that were there are as before", async () => {
    await person.bringsInATeam(moved);
    expect(await person.bringsInATeam(moved)).toMatchObject({ alreadyAdded: true });
    const { bots, routines } = await person.everythingAboutTheBots();
    expect(bots).toHaveLength(before.bots.length + 1);
    expect(bots).toEqual(expect.arrayContaining([...before.bots, expect.objectContaining({ name: "Molty" })]));
    expect(routines).toHaveLength(before.routines.length + 1);
    expect(routines).toEqual(expect.arrayContaining([...before.routines, expect.objectContaining({ name: "Molty's morning", enabled: false })]));
  });
});
