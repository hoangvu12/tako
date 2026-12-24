import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { parsePlaceUrl, pathInWords } from "../../packages/shared/app-places.ts";
import en from "../web/src/locales/en.json" with { type: "json" };
import { loadBundledSkills, selectBundledSkills } from "./skill-library.ts";
import { botsWithSkills } from "./testing/app-skills.ts";

const bundled = loadBundledSkills(join(import.meta.dirname, "..", "..", "skills"));
const map = bundled.find(({ manifest }) => manifest.id === "dusk-app")!.instructions.split(/^---$/m)[2]!;

describe("the dusk-app map", () => {
  it("opens by its name through read_skill and rides no turn by the words of a how-to question", async () => {
    const { skills, newBot } = botsWithSkills({ bundled: () => bundled });
    const bot = newBot();
    const read = await skills.readSkillTool(bot, bot.threadId, { name: "dusk-app" });
    expect(read.isError).toBeUndefined();
    expect(read.text).toContain("name: dusk-app");
    expect(read.text).toContain("tako_action search");
    for (const ask of ["How do I add a computer in dusk?", "where do I change my bot's model in the app", "how do I connect Slack in settings"]) {
      expect(selectBundledSkills(ask, [], bundled).map(({ manifest }) => manifest.id), ask).not.toContain("dusk-app");
    }
  });

  it("quotes only labels the English app shows", () => {
    const shown = new Set<string>(Object.values(en));
    const labels = [...map.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
    expect(labels.length).toBeGreaterThan(30);
    expect(labels.filter((label) => !shown.has(label))).toEqual([]);
  });

  it("names every place it links to as the app does", () => {
    const links = [...map.matchAll(/\[([^\]]+)\]\((duskbot:[^)]+)\)/g)].map(([, words, url]) => ({ words, url: url! }));
    const inApp = links.map(({ url }) => {
      const place = parsePlaceUrl(url)?.place;
      return { words: place && pathInWords(place, place.path, (label) => en[label], ""), url };
    });
    expect(links.length).toBeGreaterThan(3);
    expect(links).toEqual(inApp);
  });
});
