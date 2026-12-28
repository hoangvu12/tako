import { join } from "node:path";

import type { Message } from "../../../apps/server/store.ts";
import type { LiveCallRecord } from "../../../packages/shared/live-call-wire.ts";

export interface ChatsToSeed { basil: { threadId: string }; clove: { threadId: string }; pepper: { id: string; threadId: string }; sage: { id: string; threadId: string }; trip: string }

const dataDir = process.env.TAKO_DATA_DIR;
if (!dataDir?.includes("tako-linked-")) throw new Error("seed-chats runs only on a stopped fixture's folder");
const { basil, clove, pepper, sage, trip } = JSON.parse(process.argv[2]!) as ChatsToSeed;

const { Store } = await import("../../../apps/server/store.ts");
const { BotDocuments } = await import("../../../apps/server/bot-documents.ts");
const { keptDesigns } = await import("../kept-designs.ts");
const { createCallWords } = await import("../../../apps/server/voice/call-words.ts");
const { botFolder } = await import("../../../apps/server/bot-folder.ts");
const { createJobStore } = await import("../../../apps/server/control/jobs/job-store.ts");

const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
const start = Date.now() - 3 * 3600_000;
let count = 0;
const MORE_THAN_A_PAGE = 210;

type Said = Pick<Message, "role" | "kind"> & Partial<Message>;
const say = (threadId: string, said: Said[]) => {
  const rows: Message[] = [];
  for (const one of said) rows.push({ id: `seed-${count += 1}`, at: start + count * 45_000, parentId: rows.at(-1)?.id ?? null, ...one });
  store.importTranscript(threadId, rows, rows.at(-1)!.id);
};
const asks = (text: string): Said => ({ role: "user", kind: "text", text });
const answers = (turnId: string, text: string, more: Partial<Message> = {}): Said => ({ role: "bot", kind: "text", turnId, text, turnTerminal: true, turnCompletedAt: start + count * 45_000, ...more });

const made = new BotDocuments(join(dataDir, "bot-documents")).create(pepper.id, { title: "What to pack", kind: "markdown", content: "# What to pack\n\n- Rain jacket\n- Good shoes\n- Charger\n" }, "bot");
if (!made.ok) throw new Error(made.error);
const { id, title, kind, bytes, updatedAt, version } = made.document;

for (const [number, name] of ["Weekend trips", "Ferry timetable"].entries()) (await keptDesigns(dataDir, pepper.id)).keep({ number: number + 1, name, updatedAt: start + number });

createJobStore(botFolder).save(pepper.id, {
  id: "book-a-cabin", title: "Book a cabin", site: "cabins.example", learnedAt: start, firstTookMs: 30_000, requests: [],
  ways: [{ system: "website", blanks: [], places: [{ computerId: "studio", computerName: "Studio PC", system: "win32", wentThrough: 0, lastAt: start }], steps: [{ do: "open", url: "https://cabins.example/", shown: [] }, { do: "press", name: "Book", shown: [] }] }],
});

const call: LiveCallRecord = { callId: "call-seeded", botId: pepper.id, client: "web", startedAt: start, endedAt: start + 65_000, seconds: 65, endReason: "hung-up", title: "Packing for the trip" };
say(pepper.threadId, [
  asks("What should I pack?"),
  { role: "bot", kind: "activity", turnId: "turn-list", tool: { name: "Bash", ok: true, summary: "List the packing notes", input: JSON.stringify({ command: "cat notes.md" }), output: Array.from({ length: 60 }, (_, line) => `line ${line + 1} of the packing notes, kept from the last trip`).join("\n") } },
  answers("turn-list", "The list is ready.", { document: { botId: pepper.id, id, title, kind, bytes, lines: ["What to pack", "Rain jacket"], updatedAt, version, change: "created" } }),
  { role: "bot", kind: "call", call },
]);
say(trip, [asks("Plan the trip for me."), answers("turn-plan", "Two days by the sea, then one in the hills.")]);
const firstNote = `seed-${count + 1}`;
say(basil.threadId, [...Array.from({ length: MORE_THAN_A_PAGE }, (_, note) => asks(`Garden note ${note + 1}`)), { ...asks("Is this one still true?"), replyToId: firstNote }, answers("turn-garden", "Yes, it is.")]);
say(clove.threadId, [asks("Read my calendar."), { role: "bot", kind: "connector", connector: { slug: "googlecalendar", label: "Google Calendar", description: "Reads and plans your events.", status: "required", resumeKey: "calendar" } }]);
say(sage.threadId, [asks("Which ferry is the quiet one?"), answers("turn-quiet", "The one at 9:00.")]);
const pair = store.pairThread(pepper.id, { botId: sage.id, name: "Sage" }, false)!;
say(pair.threadId, [asks("Can you look up the ferry times?"), answers("turn-ferry", "The ferry leaves at 7:30 and at 9:00."), asks("Thank you. Is there one on Sunday?"), answers("turn-sunday", "Yes, one at 10:15.")]);

const words = createCallWords({ dataDir, scrub: (text) => text });
for (const [index, text] of ["What do I still need?", "A rain jacket and a charger.", "Put them on the list."].entries()) {
  words.put({ threadId: pepper.threadId, callId: call.callId }, { id: `line-${index}`, who: index % 2 ? "bot" : "person", text, at: start + index * 5_000 });
}
