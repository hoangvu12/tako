import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_BOT_BODY } from "../../packages/shared/body-migration.ts";
import { TAKO_BODY_IDS, TAKO_LOOK_IDS } from "../../packages/shared/tako-looks.ts";
import { freshLook, STARTER_COLORS } from "./bot-look.ts";

describe("a new bot's first look", () => {
  it("is always the mascot's own shape, never a metal colour", () => {
    expect(STARTER_COLORS).not.toContain("silver");
    expect(STARTER_COLORS).not.toContain("chrome");
    for (const roll of [0, 0.5, 0.999]) expect(freshLook([], () => roll).mascotBody).toBe(DEFAULT_BOT_BODY);
  });

  it("picks its colour at random, preferring one no bot here wears yet", () => {
    expect(freshLook([], () => 0).color).not.toBe(freshLook([], () => 0.999).color);
    const worn = [{ color: "red" as const }, { color: "blue" as const }];
    for (const roll of [0, 0.3, 0.6, 0.999]) expect(["red", "blue"]).not.toContain(freshLook(worn, () => roll).color);
  });

  it("wears a random tako look", () => {
    expect(freshLook([], () => 0).look).toBe(TAKO_LOOK_IDS[0]);
    expect(freshLook([], () => 0.999).look).toBe(TAKO_LOOK_IDS.at(-1));
  });

  it("stands on a random tako body", () => {
    expect(freshLook([], () => 0).takoBody).toBe(TAKO_BODY_IDS[0]);
    expect(freshLook([], () => 0.999).takoBody).toBe(TAKO_BODY_IDS.at(-1));
  });
});
