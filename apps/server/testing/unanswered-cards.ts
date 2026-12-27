import type { ChildProcess } from "node:child_process";
import { subscribe } from "node:diagnostics_channel";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TestRunner, type RunnerTestCase } from "vite-plus/test";

import { personWait } from "../../../packages/shared/person-wait.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import { openCardRowsIn } from "../open-card-rows.ts";
import { RUN_MARKER } from "../run-health.ts";
import { leavesCardsOpen } from "./leave-cards-open.ts";

const UNANSWERED_MS = 10_000;
const LOOK_EVERY_MS = 250;
const SHOWN_CHARS = 300;

const { setInterval: repeat, clearInterval: stopRepeating } = globalThis;
const clock = Date.now.bind(Date);

const servers = new Map<ChildProcess, string>();
const whenServerStarts = new Set<() => void>();

subscribe("tracing:child_process.spawn:start", (message) => {
  const { process: child, options } = message as { process: ChildProcess; options: { env?: NodeJS.ProcessEnv } };
  const { TAKO_DATA_DIR, HOME } = options.env ?? {};
  const dataDir = TAKO_DATA_DIR ?? (HOME && join(HOME, ".tako"));
  if (!dataDir) return;
  servers.set(child, dataDir);
  for (const startLooking of whenServerStarts) startLooking();
});

interface OpenCard { key: string; openedAt: number; dataDir: string; threadId: string; card: OptionCardData }

function savedIn<Saved>(dataDir: string, file: string): Saved | undefined {
  try {
    return JSON.parse(readFileSync(join(dataDir, file), "utf8")) as Saved;
  } catch {
    return undefined;
  }
}

const hasSetUpItsFiles = (server: ChildProcess, dataDir: string) => savedIn<{ pid: number }>(dataDir, RUN_MARKER)?.pid === server.pid;

function askingCards(dataDir: string): OpenCard[] {
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(join(dataDir, "messages.db"), { readOnly: true });
    return openCardRowsIn(database).flatMap(({ threadId, id, at, card: json }) => {
      const card = JSON.parse(json!) as OptionCardData;
      return personWait({ id, at, kind: "options", card }) ? [{ key: `${dataDir} ${threadId} ${id}`, openedAt: at, dataDir, threadId, card }] : [];
    });
  } catch {
    return [];
  } finally {
    database?.close();
  }
}

function openCards(): OpenCard[] {
  return [...servers].flatMap(([child, dataDir]) => {
    if (child.exitCode === null && child.signalCode === null) return hasSetUpItsFiles(child, dataDir) ? askingCards(dataDir) : [];
    servers.delete(child);
    return [];
  });
}

function unanswered({ dataDir, threadId, card: { title, subtitle } }: OpenCard): Error {
  const bot = savedIn<Array<{ name: string }>>(dataDir, "bots.json")?.find((one) => JSON.stringify(one).includes(threadId));
  const asks = subtitle.length > SHOWN_CHARS ? `${subtitle.slice(0, SHOWN_CHARS)}…` : subtitle;
  const error = new Error(`An ask card is waiting and nobody answers it: "${title}"\n${asks}\nIt stands in ${bot ? `a chat of ${bot.name}` : "a chat"} (${threadId}).\nThe test stopped here instead of waiting for its time limit. Answer the card in the test, or call leaveCardsOpen() when it is meant to stay.`);
  error.stack = `Error: ${error.message}`;
  return error;
}

export async function failAtUnansweredCard(test: RunnerTestCase): Promise<void> {
  if (test.concurrent) return await TestRunner.getTestFn(test)();
  const testBegan = clock();
  const openSince = new Map<string, number>();
  let timer: NodeJS.Timeout | undefined;
  let startLooking = () => {};
  const cardStayed = new Promise<never>((_, reject) => {
    startLooking = () => { timer ??= repeat(() => {
      if (leavesCardsOpen(test)) return;
      const open = openCards().filter(({ openedAt }) => openedAt >= testBegan), stillOpen = new Set(open.map(({ key }) => key));
      for (const key of openSince.keys()) if (!stillOpen.has(key)) openSince.delete(key);
      for (const card of open) {
        const { key } = card;
        const since = openSince.get(key) ?? clock();
        openSince.set(key, since);
        if (clock() - since >= UNANSWERED_MS) reject(unanswered(card));
      }
    }, LOOK_EVERY_MS); };
  });
  whenServerStarts.add(startLooking);
  if (servers.size > 0) startLooking();
  try {
    await Promise.race([TestRunner.getTestFn(test)(), cardStayed]);
  } finally {
    whenServerStarts.delete(startLooking);
    stopRepeating(timer);
  }
}
