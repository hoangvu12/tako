//   node build/art/render.mjs --preview <dir>   writes a sample share card
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { C, renderPng, scene } from "./pixel-scene.mjs";

const preview = process.argv.includes("--preview") ? process.argv[process.argv.indexOf("--preview") + 1] : null;
if (preview) mkdirSync(preview, { recursive: true });

/** a bot's share card, 1200 by 630: the bot big on its hill and its name in a speech bubble */
export function botCard({ name, body, colour, line }) {
  const s = scene(1200, 630, { cell: 10, seed: name.length * 7 + 3 });
  s.sky([[C.sky0, 0], [C.sky1, 8], [C.sky2, 24], [C.sky3, 38], [C.canvas, 44]]);
  s.cloud(160, 6, 18, C.pink).cloud(1030, 10, 14, C.lemon);
  s.ground(50, { flowers: 9, avoid: [[320, 530, 560, 100]] });
  s.hill(600, 50, 30, 3);
  s.bot(body, colour, 600, 470, 12);
  s.bot("mochi", C.pinkBot, 250, 500, 4).bot("loaf", C.tangerine, 960, 500, 4).bot("goo", C.mint, 1040, 500, 3.5);
  s.bubble(600, 266, `hi, i'm ${name}!`, { size: 34, pad: 22, u: 4 });
  s.text(600, 572, line, { size: 26, anchor: "middle" });
  s.text(600, 606, "made with dusk bot", { size: 18, fill: C.inkSoft, anchor: "middle" });
  return s.svg();
}

if (preview) {
  writeFileSync(join(preview, "share-card.png"), renderPng(botCard({ name: "quill", body: "hoot", colour: C.violet, line: "writes your weekly update every friday" })));
}
