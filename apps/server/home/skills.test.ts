import { existsSync, renameSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { withSwitch } from "../../../packages/shared/app-skills.ts";
import { APP_SKILLS_DIR, keepSkillFiles } from "../app-skills/files.ts";
import { appSkill, appSkills, appSkillText, appSkillWire, carriedSkill, removeAppSkill, replaceAppSkill, setEveryBot, takeInSkill } from "../app-skills/list.ts";
import { aloneLink, botsWithSkills, skillInApp, skillMd } from "../testing/app-skills.ts";
import { skillsDoc, startSkillFiles } from "./skills.ts";
import type { AgreedVersions } from "./docs.ts";

const folders: string[] = [];
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => {
  vi.useRealTimers();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function device(name: string) {
  const folder = `${APP_SKILLS_DIR}-${name}`, { store, skills, newBot } = botsWithSkills(), doc = skillsDoc({ deviceName: () => name, store });
  folders.push(folder);
  function here<T>(act: () => T): T {
    vi.advanceTimersByTime(1_000);
    if (existsSync(folder)) renameSync(folder, APP_SKILLS_DIR);
    try {
      return act();
    } finally {
      if (existsSync(APP_SKILLS_DIR)) renameSync(APP_SKILLS_DIR, folder);
    }
  }
  const switchedOn = (id: string) => skills.listBotSkills(store.bot(id)!).map((skill) => skill.name).sort();
  return {
    here,
    bot: (on: readonly string[] = []) => here(() => newBot({ name }, on).id),
    leaveOff: (id: string, skill: string) => here(() => store.patchBot(id, withSwitch(store.bot(id)!, appSkill(skill)!, false))),
    list: () => here(() => doc.read()),
    seen: () => here(() => doc.seen!(doc.read())),
    take: (list: unknown, joining: boolean) => here(() => doc.write(list, joining)),
    push: (list: unknown, seen?: AgreedVersions) => here(() => doc.write(doc.merge(doc.read(), list, seen), seen === undefined)),
    on: (...bots: string[]) => here(() => bots.map(switchedOn)),
    skills: () => here(() => appSkills().map(({ name, description, everyBot }) => [name, description, everyBot ?? false])),
  };
}

function twoWithOneSkillEach() {
  const home = device("desktop"), laptop = device("laptop");
  const [desk, book] = [home, laptop].map((one) => one.here(() => skillInApp("review", { origins: [{ device: one === home ? "desktop" : "laptop", app: "claudeCode", path: "/review" }] })));
  return { home, laptop, desk: desk!, book: book! };
}

describe("joining two devices that have the same skill", () => {
  it.each([["once", 1], ["twice, when the first answer got lost", 2]])("keeps every bot's switches and \"Every bot\" of either, pushed %s", (_, times) => {
    const { home, laptop, book } = twoWithOneSkillEach();
    const [has, hasNot] = [home.bot(["review"]), home.bot()];
    laptop.here(() => setEveryBot(book.id, true));
    const [uses, keepsOff] = [laptop.bot(), laptop.bot()];
    laptop.leaveOff(keepsOff, "review");
    for (let push = 0; push < times; push += 1) home.push(laptop.list());
    laptop.take(home.list(), true);
    for (const one of [home, laptop]) {
      expect(one.skills()).toEqual([["review", "Does review.", true]]);
      expect(one.here(() => appSkill("review")!.origins.map((origin) => origin.device)), "each device's own original").toEqual(["desktop", "laptop"]);
    }
    expect(home.on(has, hasNot, home.bot()), "the last one is new").toEqual([["review"], [], ["review"]]);
    expect(laptop.on(uses, keepsOff, laptop.bot())).toEqual([["review"], [], ["review"]]);
  });

  it("gives a third device's bots nothing either, until someone turns \"Every bot\" on after that", () => {
    const { home, laptop, book } = twoWithOneSkillEach(), tablet = device("tablet"), notes = home.here(() => skillInApp("notes"));
    laptop.here(() => { setEveryBot(book.id, true); skillInApp("travel", { everyBot: true }); });
    tablet.take(home.list(), true);
    const old = tablet.bot();
    home.push(laptop.list());
    tablet.take(home.list(), false);
    expect(tablet.on(old, tablet.bot())).toEqual([[], ["review", "travel"]]);
    home.here(() => setEveryBot(notes.id, true));
    tablet.take(home.list(), false);
    expect(tablet.on(old)).toEqual([["notes"]]);
  });

  it("keeps \"Every bot\" of a skill that a bot brought along before the lists were joined", () => {
    const { home, laptop, desk, book } = twoWithOneSkillEach();
    const travel = laptop.here(() => skillInApp("travel", { everyBot: true }));
    laptop.here(() => setEveryBot(book.id, true));
    const carried = laptop.here(() => [book, travel].map((skill) => carriedSkill(appSkill(skill.id)!)));
    home.here(() => {
      for (const skill of carried) takeInSkill(skill, "Nova");
      replaceAppSkill(desk.id, { skillMd: skillMd("review", "Reviews twice."), files: [] });
    });
    const old = home.bot(["travel"]), none = home.bot();
    home.push(laptop.list());
    laptop.take(home.list(), true);
    for (const one of [home, laptop]) expect(one.skills()).toEqual([["review", "Reviews twice.", true], ["travel", "Does travel.", true]]);
    expect(home.on(old, none, home.bot())).toEqual([["travel"], [], ["review", "travel"]]);
  });

  it("takes a text changed on the joining device before it had the joined list, and keeps \"Every bot\" of the other", () => {
    const { home, laptop, desk, book } = twoWithOneSkillEach();
    home.here(() => setEveryBot(desk.id, true));
    const seen = laptop.seen(), uses = laptop.bot(["review"]), usesNot = laptop.bot();
    home.push(laptop.list());
    laptop.here(() => replaceAppSkill(book.id, { skillMd: skillMd("review", "Reviews twice."), files: [] }));
    home.push(laptop.list(), seen);
    laptop.take(home.list(), true);
    for (const one of [home, laptop]) expect(one.skills()).toEqual([["review", "Reviews twice.", true]]);
    expect(laptop.on(uses, usesNot)).toEqual([["review"], []]);
  });
});

it("a skill that gets another name when the lists are joined keeps its files on the device it came from", () => {
  const home = device("desktop"), laptop = device("laptop");
  home.here(() => skillInApp("review"));
  laptop.here(() => skillInApp("review", { skillMd: skillMd("review", "The laptop's way.") }));
  home.push(laptop.list());
  laptop.take(home.list(), true);
  const renamed = laptop.here(() => {
    keepSkillFiles(appSkill("review")!, { skillMd: skillMd("review"), files: [] });
    startSkillFiles(aloneLink, () => {});
    return { ...appSkillWire(appSkill("review-laptop")!), text: appSkillText("review-laptop")?.skillMd };
  });
  expect(renamed.waiting).toBeUndefined();
  expect(renamed.text).toBe(skillMd("review-laptop", "The laptop's way.", "Steps for review."));
});

it("a skill removed on one device goes on the other, unless it changed there since", () => {
  const home = device("desktop"), laptop = device("laptop");
  home.here(() => { skillInApp("review"); skillInApp("travel"); });
  laptop.take(home.list(), true);
  const seen = laptop.seen();
  laptop.here(() => { for (const skill of appSkills()) removeAppSkill(skill.id); });
  home.here(() => replaceAppSkill(appSkill("travel")!.id, { skillMd: skillMd("travel", "Checks prices too."), files: [] }));
  home.push(laptop.list(), seen);
  expect(home.skills()).toEqual([["travel", "Checks prices too.", false]]);
});
