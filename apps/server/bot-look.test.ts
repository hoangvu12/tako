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

  it("wears a random one of the looks, any of them and nothing else", () => {
    expect(TAKO_LOOK_IDS).toEqual([
      "plain", "halo", "shades", "moustache", "headphones", "smug", "worried", "wide-eyes", "star-eyes", "heart-eyes", "deadpan",
      "wink", "white-glasses", "glasses", "visor", "face-mask", "gentleman", "fang", "shark-teeth", "buck-teeth", "tongue-out",
      "cookie", "mic", "lightsticks", "laptop", "book", "mug", "sunflower", "neck-bow", "suit", "cape", "blanket", "shark-hood",
    ]);
    const worn = Array.from({ length: 330 }, (_, i) => freshLook([], () => i / 330).look);
    expect(new Set(worn)).toEqual(new Set(TAKO_LOOK_IDS));
  });

  it("stands on a random tako body", () => {
    expect(freshLook([], () => 0).takoBody).toBe(TAKO_BODY_IDS[0]);
    expect(freshLook([], () => 0.999).takoBody).toBe(TAKO_BODY_IDS.at(-1));
  });
});
