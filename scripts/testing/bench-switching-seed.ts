// Seeds a fixture data folder for scripts/bench-switching.ts before its server starts: five conversations of text,
// tool rows and pictures of different shapes, and some quiet bots around them. Runs only in a child whose
// TAKO_DATA_DIR and HOME are the fixture's own folder; prints the ids the bench needs as JSON.
//   TAKO_DATA_DIR=... node --experimental-strip-types scripts/testing/bench-switching-seed.ts MESSAGES
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { messageLog } from "./bench-seed-log.ts";
import { encodePng } from "./png.ts";

const dataDir = process.env.TAKO_DATA_DIR;
if (!dataDir || !dataDir.includes("tako-bench-")) throw new Error("bench-switching-seed runs only on a bench fixture folder");
const [messages = 80] = process.argv.slice(2).map(Number);

const { Store } = await import("../../apps/server/store.ts");
const { ATTACHMENTS_DIR } = await import("../../apps/server/attachments.ts");

/** A banded picture, so it has real bytes to fetch and decode. */
const banded = (width: number, height: number, hue: number) =>
  encodePng(width, height, (x, y) => [(hue + x * 7 + y) & 0xff, (hue * 3 + y * 5) & 0xff, (x ^ y) & 0xff]);

mkdirSync(ATTACHMENTS_DIR, { recursive: true, mode: 0o700 });
const SHAPES: Array<[number, number]> = [[1200, 800], [640, 960], [1600, 420], [320, 200], [900, 900]];
const pictures = SHAPES.map(([width, height], index) => {
  const path = join(ATTACHMENTS_DIR, `bench-switch-${index}.png`);
  writeFileSync(path, banded(width, height, index * 40));
  return { path, width, height };
});

const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
const log = messageLog(3);

function botText(name: string, turn: number): string {
  const parts = [
    `${name} here. Turn ${turn}: I checked **item ${turn}** and the [report](https://example.com/report/${turn}) is ready.`,
    `- The sync finished in ${turn % 17 + 3} minutes.\n- Three records were skipped.\n- The draft is in your inbox.`,
  ];
  if (turn % 5 === 0) parts.push("```ts\nexport const total = rows.reduce((sum, row) => sum + row.value, 0);\n```");
  parts.push(`Next I will ${turn % 2 ? "check the remaining accounts" : "send the summary"}.`);
  return parts.join("\n\n");
}

function conversation(name: string, count: number, offset: number) {
  const { rows, push } = log.conversation();
  for (let turn = 1; rows.length < count; turn += 1) {
    const turnId = log.id("turn");
    const picture = pictures[(turn + offset) % pictures.length]!;
    push({ role: "user", kind: "text", text: turn % 7 === 3
      ? `What is in this one?\n<attached-image path="${picture.path}" name="photo-${turn}.png" />`
      : `Item ${turn} please, ${name}` });
    if (rows.length < count - 1) push({ role: "bot", kind: "activity", turnId, tool: { name: "Read", ok: true, summary: `Read item-${turn}`, input: `{"path":"item-${turn}"}`, output: "ok" } });
    if (rows.length >= count) break;
    push({
      role: "bot", kind: "text", turnId, text: botText(name, turn), turnTerminal: true, turnCompletedAt: log.now(),
      ...(turn % 3 === 0 ? { attachments: [{ kind: "image" as const, path: picture.path, mime: "image/png", name: `chart-${turn}.png` }] } : {}),
    });
  }
  // the newest reply always carries a picture, so the bottom of every chat has one to load
  const last = rows.at(-1)!;
  if (last.role === "bot" && last.kind === "text" && !last.attachments) {
    const picture = pictures[offset % pictures.length]!;
    last.attachments = [{ kind: "image", path: picture.path, mime: "image/png", name: "latest.png" }];
  }
  return rows;
}

const NAMES = ["Bolt", "Nova", "Quill", "Rivet", "Tally"];
const chats: Array<{ id: string; threadId: string; name: string; lastId: string }> = [];
for (const [index, name] of NAMES.entries()) {
  const bot = store.createBot({ name, section: "Team", description: `${name} helps with things.` }, { seedMessages: false });
  const rows = conversation(name, messages + index * 7, index);
  store.importTranscript(bot.threadId, rows, rows.at(-1)!.id);
  chats.push({ id: bot.id, threadId: bot.threadId, name, lastId: rows.at(-1)!.id });
}
for (let index = 0; index < 10; index += 1) {
  const bot = store.createBot({ name: `Quiet ${index + 1}`, section: "Others", description: "A quiet bot." }, { seedMessages: false });
  const rows = conversation(bot.name, 4, index);
  store.importTranscript(bot.threadId, rows, rows.at(-1)!.id);
}

process.stdout.write(`${JSON.stringify({ chats, pictures: pictures.map(({ width, height }) => ({ width, height })) })}\n`);
