import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { takeInSkills } from "../app-skills/own-skills.ts";
import { botFolder } from "../bot-folder.ts";
import { createJobStore } from "../control/jobs/job-store.ts";
import { BotDocuments } from "../bot-documents.ts";
import { switchRoutineOn } from "../bot-moves.ts";
import type { AutoChoice } from "../computers/auto-computer.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { DesignStore } from "../designs/store.ts";
import type { RoutineManager } from "../routines.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { keepOutputsOfReturnedChat } from "../tool-output.ts";
import type { WebhookManager } from "../webhooks.ts";
import { moveInRefusal } from "./move-routes.ts";
import { workspaceDir } from "../workspace.ts";
import { carriedComputer, moveAbandon, moveBegin, moveChats, moveDone, moveFiles, moveJoin, moveLive, movePart, moveRequest, nameHere, PARCEL_UPLOAD, UNANSWERED_MS } from "./link-routes.ts";
import type { MovedOutEntries } from "./moved-out.ts";
import { attachmentsMissing, carriedChatsSchema, chatsThatDiffer, placeChats, placeTranscriptIfWhole } from "./chats.ts";
import { checkRoutines, joinMemory, OWN_FILES, takeInFiles, takeInRoutine, unusedFolder } from "./join-main-bot.ts";
import type { ToDoListStore } from "../to-do/to-do-list.ts";
import { mainBotParcelSchema } from "./main-bot-parcel.ts";
import { parcelSchema, type Parcels } from "./parcel.ts";
import { openSelfApi, type SelfApi, type SelfSessions } from "./self-api.ts";
import { savedById } from "./saved-by-id.ts";
import { designsFolder, documentsFolder, foldersOf, PAGES_FOLDER, singleFilesOf } from "./places.ts";
import { asideFolder, asideName, putFoldersBack, setFoldersAside } from "./set-aside.ts";
import { finishFolder, isExactly, missingFiles, placeFiles, removeExtras, wholeFolderSchema, type Destination, type WholeFolder } from "./whole-folder.ts";

export interface ReceiveDeps {
  link: Pick<DeviceLink, "id" | "devices" | "handle">;
  store: Pick<Store, "ownBot" | "patchBot" | "deleteBot" | "arriving"> & Parameters<typeof placeChats>[0];
  routines(): Pick<RoutineManager, "listRoutines" | "update"> | null;
  webhooks(): Pick<WebhookManager, "update"> | null;
  sessions: SelfSessions;
  loopbackUrl: string;
  dataDir: string;
  keepAutoChoice(botId: string, choice: AutoChoice): void;
  movedOut: Pick<MovedOutEntries, "get" | "remove">;
  parcels: Pick<Parcels, "unpack" | "startWaiting" | "takeOver">;
  toDo: Pick<ToDoListStore, "takeIn">;
  closeFiles(botId: string): Promise<void>;
  stopUsing(botId: string): Promise<void>;
  tell(botId: string, text: string): void;
  notify(bot: { id: string; name: string; threadId: string }, text: string): void;
}

const arrivalSchema = z.object({
  from: z.string(),
  state: z.enum(["arriving", "ready", "done"]),
  at: z.number(),
  joins: z.object({ into: z.string(), folder: z.string().optional(), notes: z.array(z.string()).optional(), done: z.array(z.string()) }).optional(),
  goes: z.object({ on: z.array(z.string()), computer: carriedComputer, stayedBehind: z.string() }).optional(),
  told: z.literal(true).optional(),
  placesCleared: z.literal(true).optional(),
  aside: z.string().optional(),
  puttingBack: z.literal(true).optional(),
});
type Arrival = z.infer<typeof arrivalSchema>;
const REPEATED_DONE_ANSWERED_MS = 7 * 24 * 60 * 60 * 1000;
const LOOK_MS = 30_000;

const ROUTES_BY_BOT_QUERY = [
  { methods: ["GET", "POST"], path: /^\/api\/cloud-send\/memory$/u },
  { methods: ["GET"], path: /^\/\.well-known\/tako\/environment$/u },
];

function refusal(bot: string, method: string, route: string): string | null {
  const url = new URL(route, "http://device-move");
  if (ROUTES_BY_BOT_QUERY.some((rule) => rule.methods.includes(method) && rule.path.test(url.pathname))) {
    const asked = url.searchParams.get("bot");
    return asked === null || asked === bot ? null : "This move only reaches its own bot.";
  }
  return moveInRefusal(bot, method, url.pathname, url);
}

export function createDeviceMoveReceiver(deps: ReceiveDeps): { start(): void } {
  const staging = join(deps.dataDir, "tmp", "device-move");
  const { entries: arrivals, save } = savedById(join(deps.dataDir, "device-moves-in.json"), arrivalSchema);
  const apis = new Map<string, SelfApi>();
  const underWay = new Map<string, Promise<unknown>>();

  const api = (bot: string) => {
    let open = apis.get(bot);
    if (!open) { open = openSelfApi(deps.loopbackUrl, deps.sessions); apis.set(bot, open); }
    return open;
  };
  const closeApi = (bot: string) => { apis.get(bot)?.close(); apis.delete(bot); };
  const staged = (bot: string, upload: string) => join(staging, `${bot}-${upload}.part`);

  const arriving = (bot: string, from: string): Arrival => {
    const arrival = arrivals.get(bot);
    if (arrival?.state !== "arriving" || arrival.from !== from) throw new DeviceLinkError(409, "This bot is not moving here from that device.");
    return arrival;
  };

  const stillArriving = (bot: string): boolean => {
    const movedTo = deps.store.ownBot(bot)?.movedTo;
    return movedTo?.state === "moving" && movedTo.team.id === deps.link.id;
  };

  const placesOf = (bot: string) => [...foldersOf(bot), ...singleFilesOf(bot)];
  const deletePlaces = (bot: string) => { for (const place of placesOf(bot)) rmSync(join(deps.dataDir, place), { recursive: true, force: true }); };
  const asideHere = (bot: string) => asideName(deps.store.ownBot(bot)?.name ?? deps.movedOut.get(bot)?.name ?? bot);
  const holdsFiles = (place: string) => {
    const info = statSync(join(deps.dataDir, place), { throwIfNoEntry: false });
    return info?.isFile() || (info?.isDirectory() && readdirSync(join(deps.dataDir, place), { recursive: true, withFileTypes: true }).some((entry) => !entry.isDirectory()));
  };

  function clearPlaces(bot: string): void {
    const held = placesOf(bot).filter(holdsFiles);
    const aside = arrivals.get(bot)!.aside ?? (held.length ? asideHere(bot) : undefined);
    keep(bot, { aside });
    if (aside) setFoldersAside(deps.dataDir, aside, held);
    deletePlaces(bot);
    keep(bot, { placesCleared: true });
  }

  const remove = (bot: string) => once(`remove ${bot}`, async () => {
    const { joins, placesCleared, aside, puttingBack } = arrivals.get(bot)!;
    if (!joins && (stillArriving(bot) || !deps.store.ownBot(bot))) {
      await deps.stopUsing(bot);
      if (!puttingBack) {
        if (!placesCleared) clearPlaces(bot);
        if (stillArriving(bot)) deps.store.deleteBot(bot, { livesElsewhere: true });
        deletePlaces(bot);
      }
      if (aside) {
        keep(bot, { puttingBack: true });
        putFoldersBack(deps.dataDir, aside, placesOf(bot));
      }
    }
    arrivals.delete(bot);
    save();
    cleanUp(bot);
  });

  function cleanUp(bot: string): void {
    closeApi(bot);
    const longerIds = [...arrivals.keys()].filter((id) => id.startsWith(`${bot}-`));
    const isIts = (name: string) => name.startsWith(`${bot}-`) && !longerIds.some((id) => name.startsWith(`${id}-`));
    for (const name of readdirSync(staging).filter(isIts)) rmSync(join(staging, name), { recursive: true, force: true });
  }

  function discardUnfinishedArrivals(): void {
    for (const [bot, arrival] of arrivals) {
      if (arrival.state === "arriving") void remove(bot).catch((error: unknown) => console.warn(`device move: what arrived of ${bot} could not be removed: ${String(error)}`));
      else if (arrival.state === "done" && Date.now() - arrival.at > REPEATED_DONE_ANSWERED_MS) { arrivals.delete(bot); save(); }
    }
  }

  mkdirSync(staging, { recursive: true, mode: 0o700 });

  const nameOf = (deviceId: string) => deps.link.devices().find((device) => device.id === deviceId)?.name ?? deviceId;

  deps.link.handle(moveBegin, async ({ bot, into }, caller) => {
    await underWay.get(`arrive ${bot}`)?.catch(() => {});
    if (arrivals.has(bot) && arrivals.get(bot)!.state !== "done") await remove(bot);
    if (deps.store.ownBot(bot)) throw new DeviceLinkError(409, `${nameHere(deps.link)} already has this bot.`);
    if (into) mainBotHere(into);
    arrivals.set(bot, { from: caller.id, state: "arriving", at: Date.now(), ...(into && { joins: { into, done: [] } }) });
    save();
    if (!into) clearPlaces(bot);
    return {};
  });

  deps.link.handle(movePart, async ({ bot, upload, offset, data }, caller) => {
    arriving(bot, caller.id);
    const path = staged(bot, upload);
    const held = (() => { try { return statSync(path).size; } catch { return 0; } })();
    if (offset !== held) throw new DeviceLinkError(409, `The upload holds ${held} bytes, not ${offset}.`);
    const bytes = Buffer.from(data, "base64");
    appendFileSync(path, bytes, { mode: 0o600 });
    return { received: held + bytes.length };
  });

  deps.link.handle(moveRequest, async ({ bot, method, route, json, bytes, upload, type }, caller) => {
    arriving(bot, caller.id);
    const refused = refusal(bot, method, route);
    if (refused) throw new DeviceLinkError(403, refused);
    const body = upload !== undefined ? { data: readFileSync(staged(bot, upload)), type: type ?? "application/octet-stream" }
      : bytes !== undefined ? { data: Buffer.from(bytes, "base64"), type: type ?? "application/octet-stream" }
        : json !== undefined ? { data: JSON.stringify(json), type: "application/json" } : undefined;
    deps.store.arriving.set(bot, { team: { id: deps.link.id, name: nameHere(deps.link) }, state: "moving", at: Date.now() });
    const response = await api(bot).fetch(method, route, body).finally(() => deps.store.arriving.delete(bot));
    if (upload !== undefined) rmSync(staged(bot, upload), { force: true });
    const text = await response.text();
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    return { status: response.status, body: parsed };
  });

  const once = <T>(step: string, work: () => Promise<T>): Promise<T> => {
    const going = (underWay.get(step) ?? work().finally(() => underWay.delete(step))) as Promise<T>;
    underWay.set(step, going);
    return going;
  };

  const keep = (bot: string, change: Partial<Arrival>) => {
    arrivals.set(bot, { ...arrivals.get(bot)!, ...change });
    save();
  };

  const mainBotHere = (into: string) => {
    const main = deps.store.ownBot(into);
    const routines = deps.routines();
    if (!main?.defaultBot || main.movedTo || !routines) throw new DeviceLinkError(503, `The main bot on ${nameHere(deps.link)} can't take this in now.`);
    return { main, routines };
  };

  const listed = (bot: string, upload: string): WholeFolder => wholeFolderSchema.parse(JSON.parse(readFileSync(staged(bot, upload), "utf8")));

  const besideMainBot = (bot: string) => `tmp/device-move/${bot}-joins`;
  const documentsBeside = (bot: string) => `tmp/device-move/${bot}-documents`;
  const designsBeside = (bot: string) => `tmp/device-move/${bot}-designs`;

  const destination = (bot: string): Destination => {
    const workspace = `workspaces/${bot}`;
    const from = arrivals.get(bot)!.joins && besideMainBot(bot);
    return {
      dataDir: deps.dataDir,
      arriving: staged(bot, "placing"),
      folders: from ? new Map([[workspace, `${from}/${OWN_FILES}`], [documentsFolder(bot), documentsBeside(bot)], [designsFolder(bot), designsBeside(bot)]]) : new Map(foldersOf(bot).map((folder) => [folder, folder])),
      files: from ? [] : singleFilesOf(bot),
      sharedFolder: PAGES_FOLDER,
      realNamesIn: from ?? workspace,
    };
  };

  deps.link.handle(moveFiles, async ({ bot, folder, sent }, caller) => {
    arriving(bot, caller.id);
    await deps.closeFiles(bot);
    const list = listed(bot, folder);
    await removeExtras(destination(bot), list);
    if (sent) {
      await placeFiles(destination(bot), list, sent.files, staged(bot, sent.upload));
      rmSync(staged(bot, sent.upload), { force: true });
    }
    return { missing: await missingFiles(destination(bot), list) };
  });

  const arrivedFolder = async (bot: string, folder: string) => {
    const list = listed(bot, folder);
    await deps.closeFiles(bot);
    if (!await isExactly(destination(bot), list)) throw new DeviceLinkError(409, "The bot's files are not the same on both devices.");
    await finishFolder(destination(bot), list);
  };

  deps.link.handle(moveChats, async ({ bot, chats, sent = [] }, caller) => {
    arriving(bot, caller.id);
    if (!stillArriving(bot)) throw new DeviceLinkError(409, "This bot did not arrive here.");
    const carried = carriedChatsSchema.parse(JSON.parse(readFileSync(staged(bot, chats), "utf8")));
    const arrivedWhole = new Set<string>();
    for (const { threadId, upload } of sent) {
      if (placeTranscriptIfWhole(deps.store, bot, deps.dataDir, carried, threadId, JSON.parse(readFileSync(staged(bot, upload), "utf8")))) arrivedWhole.add(threadId);
      rmSync(staged(bot, upload), { force: true });
    }
    const differ = chatsThatDiffer(deps.store, carried).filter((threadId) => !arrivedWhole.has(threadId));
    const attachments = await attachmentsMissing(carried);
    if (!differ.length && !attachments.length) {
      placeChats(deps.store, bot, deps.dataDir, carried);
      for (const { threadId } of carried.chats) keepOutputsOfReturnedChat(threadId);
    }
    return { differ, attachments };
  });

  const arrived = (bot: string, from: string, work: () => Promise<Pick<Arrival, "goes">>) => once(`arrive ${bot}`, async () => {
    const known = arrivals.get(bot);
    if (known?.from === from && known.state !== "arriving") return {};
    arriving(bot, from);
    const { goes } = await work().catch((error: Error) => { throw error instanceof DeviceLinkError ? error : new DeviceLinkError(409, error.message); });
    arriving(bot, from);
    keep(bot, { state: "ready", at: Date.now(), goes });
    return {};
  });

  deps.link.handle(moveDone, ({ bot, folder, ...goes }, caller) => arrived(bot, caller.id, async () => {
    if (!deps.store.ownBot(bot)) throw new DeviceLinkError(409, "This bot did not arrive here.");
    await arrivedFolder(bot, folder);
    deps.parcels.unpack(bot, readFileSync(staged(bot, PARCEL_UPLOAD), "utf8"));
    return { goes };
  }));

  deps.link.handle(moveJoin, ({ bot, into, folder, stayedBehind }, caller) => arrived(bot, caller.id, async () => {
    mainBotHere(into);
    const parcel = mainBotParcelSchema.parse(JSON.parse(readFileSync(staged(bot, PARCEL_UPLOAD), "utf8")));
    checkRoutines(parcel);
    await arrivedFolder(bot, folder);
    return { goes: { on: parcel.on, computer: {}, stayedBehind } };
  }));

  const switchOn = (botId: string, on: readonly string[]) => {
    for (const { id, botId: owner } of deps.routines()?.listRoutines() ?? []) if (owner === botId && on.includes(`routine:${id}`)) switchRoutineOn(deps.routines(), id);
  };

  function wake(bot: string, { goes, aside }: Arrival): void {
    const { on, computer, stayedBehind } = goes!;
    if (!deps.store.ownBot(bot)) throw new DeviceLinkError(409, "This bot is no longer here.");
    if (!stillArriving(bot)) return;
    deps.parcels.startWaiting(parcelSchema.parse(JSON.parse(readFileSync(staged(bot, PARCEL_UPLOAD), "utf8"))));
    switchOn(bot, on);
    for (const key of deps.movedOut.get(bot)?.held ?? []) {
      const [kind, id] = key.split(":") as [string, string];
      if (kind === "webhook") deps.webhooks()?.update(id, { enabled: true });
    }
    deps.movedOut.remove(bot);
    if (computer.auto) deps.keepAutoChoice(bot, computer.auto);
    deps.store.patchBot(bot, { movedTo: undefined, vpsAlias: computer.vpsAlias });
    const { name, threadId } = deps.store.ownBot(bot)!;
    const language = conversationLanguage(threadId);
    if (stayedBehind) deps.tell(bot, serverLine(language, "server.moves.stayedBehind", { bot: name, here: nameHere(deps.link), list: stayedBehind }));
    if (aside) deps.tell(bot, serverLine(language, "server.moves.wasHere", { bot: name, here: nameHere(deps.link), folder: asideFolder(deps.dataDir, aside) }));
  }

  async function wakeInMainBot(bot: string, { from, joins, goes }: Arrival): Promise<void> {
    const { into, done } = joins!;
    const { main } = mainBotHere(into);
    const parcel = mainBotParcelSchema.parse(JSON.parse(readFileSync(staged(bot, PARCEL_UPLOAD), "utf8")));
    const once = async (step: string, work: () => unknown) => {
      if (done.includes(step)) return;
      await work();
      done.push(step);
      save();
    };
    const folder = joins!.folder ??= unusedFolder(into, nameOf(from));
    save();
    await once("files", () => takeInFiles(deps.dataDir, { from: besideMainBot(bot), to: `workspaces/${into}/${folder}`, parcel, staged: (upload) => staged(bot, upload) }));
    const documents = join(deps.dataDir, documentsBeside(bot));
    await once("documents", () => { if (existsSync(documents)) new BotDocuments(join(deps.dataDir, "bot-documents")).takeIn(into, documents); });
    const designs = join(deps.dataDir, designsBeside(bot));
    await once("designs", () => { if (existsSync(designs)) new DesignStore(join(deps.dataDir, "designs")).takeIn(into, designs); });
    for (const automation of parcel.automations) await once(`routine:${automation.id}`, () => takeInRoutine(api(bot), { bot, into, folder, parcel }, automation));
    await once("memory", async () => { joins!.notes = await joinMemory(into, folder, parcel.memory); });
    await once("skills", () => takeInSkills(into, parcel.skills));
    await once("known-jobs", () => createJobStore(botFolder).takeIn(into, parcel.knownJobs));
    await once("to-do", () => deps.toDo.takeIn(parcel.toDo));
    await once("waits", () => deps.parcels.takeOver(main, parcel));
    await once("on", () => switchOn(into, parcel.on));
    const onlyInFolder = joins!.notes ?? [];
    const files = existsSync(join(workspaceDir(into), folder));
    const { stayedBehind } = goes!;
    if (!files && !stayedBehind && !parcel.automations.length && !parcel.waits.length && !parcel.memory.library.length) return;
    const language = conversationLanguage(main.threadId);
    deps.tell(into, [
      serverLine(language, "server.moves.joined", { bot: main.name, device: nameOf(from) }),
      ...(files ? [serverLine(language, "server.moves.joinedFiles", { folder })] : []),
      ...(onlyInFolder.length ? [serverLine(language, "server.moves.joinedNotes", { list: onlyInFolder.join(", ") })] : []),
      ...(stayedBehind ? [serverLine(language, "server.moves.joinedWithout", { list: stayedBehind })] : []),
    ].join("\n"));
  }

  deps.link.handle(moveLive, ({ bot }, caller) => once(`live ${bot}`, async () => {
    const arrival = arrivals.get(bot);
    if (arrival?.from !== caller.id || arrival.state === "arriving") throw new DeviceLinkError(409, "This bot is not here.");
    if (arrival.state === "done") return {};
    if (arrival.joins) await wakeInMainBot(bot, arrival);
    else wake(bot, arrival);
    keep(bot, { state: "done", at: Date.now(), goes: undefined });
    cleanUp(bot);
    return {};
  }));

  setInterval(() => {
    for (const [bot, { state, at, told, from, joins }] of arrivals) {
      if (state !== "ready" || told || Date.now() - at < UNANSWERED_MS) continue;
      const about = deps.store.ownBot(joins?.into ?? bot);
      if (about) deps.notify(about, serverLine(conversationLanguage(about.threadId), joins ? "server.moves.joinSleeps" : "server.moves.sleeps", { bot: about.name, here: nameHere(deps.link), device: nameOf(from) }));
      keep(bot, { told: true });
    }
  }, Math.min(LOOK_MS, UNANSWERED_MS)).unref();

  deps.link.handle(moveAbandon, async ({ bot }, caller) => {
    await underWay.get(`arrive ${bot}`)?.catch(() => {});
    const arrival = arrivals.get(bot);
    if (arrival?.from === caller.id && arrival.state === "done") throw new DeviceLinkError(409, "This bot already lives here.");
    if (arrival?.from === caller.id) await remove(bot);
    return {};
  });
  return { start: discardUnfinishedArrivals };
}
