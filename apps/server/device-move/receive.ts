import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import { switchRoutineOn } from "../bot-moves.ts";
import type { AutoChoice } from "../computers/auto-computer.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { RoutineManager } from "../routines.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";
import type { WebhookManager } from "../webhooks.ts";
import { moveInRefusal } from "../team-move-in.ts";
import { workspaceDir } from "../workspace.ts";
import { moveAbandon, moveBegin, moveDone, moveJoin, movePart, moveRequest, nameHere, PARCEL_UPLOAD, updateFirst } from "./link-routes.ts";
import type { MovedOutEntries } from "./moved-out.ts";
import { takeInMainBot, unusedFolder } from "./join-main-bot.ts";
import { mainBotParcelSchema } from "./main-bot-parcel.ts";
import type { Parcels } from "./parcel.ts";
import { openSelfApi, type SelfApi, type SelfSessions } from "./self-api.ts";

export interface ReceiveDeps {
  link: Pick<DeviceLink, "id" | "devices" | "handle">;
  store: Pick<Store, "ownBot" | "patchBot" | "deleteBot" | "arriving">;
  routines(): Pick<RoutineManager, "listRoutines" | "update" | "remove"> | null;
  webhooks(): Pick<WebhookManager, "update"> | null;
  sessions: SelfSessions;
  loopbackUrl: string;
  dataDir: string;
  keepAutoChoice(botId: string, choice: AutoChoice): void;
  movedOut: Pick<MovedOutEntries, "get" | "remove">;
  parcels: Pick<Parcels, "unpack" | "takeOver">;
  tell(botId: string, text: string): void;
}

const arrivalSchema = z.object({ from: z.string(), state: z.enum(["arriving", "done"]), at: z.number(), joins: z.object({ into: z.string(), folder: z.string() }).optional() });
const fileSchema = z.record(z.string(), arrivalSchema);
type Arrival = z.infer<typeof arrivalSchema>;
const REPEATED_DONE_ANSWERED_MS = 7 * 24 * 60 * 60 * 1000;

const ROUTES_BEYOND_TEAM_MOVE_IN = [
  { methods: ["GET", "POST"], path: /^\/api\/cloud-send\/memory$/u },
  { methods: ["GET"], path: /^\/\.well-known\/duskbot\/environment$/u },
];

function refusal(bot: string, method: string, route: string): string | null {
  const url = new URL(route, "http://device-move");
  if (ROUTES_BEYOND_TEAM_MOVE_IN.some((rule) => rule.methods.includes(method) && rule.path.test(url.pathname))) {
    const asked = url.searchParams.get("bot");
    return asked === null || asked === bot ? null : "This move only reaches its own bot.";
  }
  return moveInRefusal({ moveIn: bot }, method, url.pathname, url);
}

export function startReceiving(deps: ReceiveDeps): void {
  const file = join(deps.dataDir, "device-moves-in.json");
  const staging = join(deps.dataDir, "tmp", "device-move");
  const arrivals = new Map(Object.entries(readSavedStateOrEmpty(file, fileSchema, {})));
  const save = () => writeFileAtomic(file, `${JSON.stringify(Object.fromEntries(arrivals))}\n`, { mode: 0o600 });
  const apis = new Map<string, SelfApi>();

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

  function remove(bot: string): void {
    if (stillArriving(bot)) deps.store.deleteBot(bot, { livesElsewhere: true });
    const joins = arrivals.get(bot)?.joins;
    if (joins) rmSync(join(workspaceDir(joins.into), joins.folder), { recursive: true, force: true });
    closeApi(bot);
    for (const name of readdirSync(staging, { withFileTypes: true }).filter((entry) => entry.name.startsWith(`${bot}-`))) rmSync(join(staging, name.name), { force: true });
    arrivals.delete(bot);
    save();
  }

  function discardUnfinishedArrivals(): void {
    for (const [bot, arrival] of arrivals) {
      if (arrival.state === "arriving") remove(bot);
      else if (!stillArriving(bot) && Date.now() - arrival.at > REPEATED_DONE_ANSWERED_MS) { arrivals.delete(bot); save(); }
    }
  }

  mkdirSync(staging, { recursive: true, mode: 0o700 });
  discardUnfinishedArrivals();

  const nameOf = (deviceId: string) => deps.link.devices().find((device) => device.id === deviceId)?.name ?? deviceId;

  const ready = { acceptsParcel: true, joinsMainBot: true } as const;
  deps.link.handle(moveBegin, async ({ bot, sendsParcel }, caller) => {
    if (!sendsParcel) throw new DeviceLinkError(409, updateFirst(nameOf(caller.id)));
    const arrival = arrivals.get(bot);
    if (arrival?.state === "arriving" && arrival.from === caller.id) return ready;
    if (deps.store.ownBot(bot)) throw new DeviceLinkError(409, `${nameHere(deps.link)} already has this bot.`);
    arrivals.set(bot, { from: caller.id, state: "arriving", at: Date.now() });
    save();
    return ready;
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

  const routinesOf = (bot: string, on: readonly string[]) =>
    (deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === bot && on.includes(`routine:${routine.id}`)).map((routine) => routine.id);

  deps.link.handle(moveDone, async ({ bot, on, computer, stayedBehind }, caller) => {
    const arrival = arrivals.get(bot);
    const accepted = arrival?.state === "done" && arrival.from === caller.id;
    if (accepted && !stillArriving(bot)) return { switched: 0 };
    if (!accepted) {
      arriving(bot, caller.id);
      if (!deps.store.ownBot(bot)) throw new DeviceLinkError(409, "This bot did not arrive here.");
      arrivals.set(bot, { from: caller.id, state: "done", at: Date.now() });
      save();
    }
    const parcel = staged(bot, PARCEL_UPLOAD);
    if (existsSync(parcel)) deps.parcels.unpack(bot, readFileSync(parcel, "utf8"));
    let switched = 0;
    for (const id of routinesOf(bot, on)) if (switchRoutineOn(deps.routines(), id)) switched++;
    for (const key of deps.movedOut.get(bot)?.held ?? []) {
      const [kind, id] = key.split(":") as [string, string];
      if (kind === "webhook") deps.webhooks()?.update(id, { enabled: true });
    }
    deps.movedOut.remove(bot);
    if (computer?.auto) deps.keepAutoChoice(bot, computer.auto);
    const machineLeftBehind = computer?.computer === "local" || computer?.computer === "vm";
    deps.store.patchBot(bot, { movedTo: undefined, computer: machineLeftBehind ? undefined : computer?.computer, vpsAlias: computer?.vpsAlias });
    rmSync(parcel, { force: true });
    if (stayedBehind) {
      const { name, threadId } = deps.store.ownBot(bot)!;
      deps.tell(bot, serverLine(conversationLanguage(threadId), "server.moves.stayedBehind", { bot: name, here: nameHere(deps.link), list: stayedBehind }));
    }
    closeApi(bot);
    return { switched };
  });

  const joining = new Map<string, Promise<void>>();

  async function takeInto(bot: string, into: string, on: readonly string[], stayedBehind: string, from: string): Promise<void> {
    const file = staged(bot, PARCEL_UPLOAD);
    const known = arrivals.get(bot);
    const accepted = known?.state === "done" && known.from === from;
    if (accepted && !existsSync(file)) return;
    if (!accepted) arriving(bot, from);
    const main = deps.store.ownBot(into);
    const routines = deps.routines();
    if (!main?.defaultBot || main.movedTo || !routines) throw new DeviceLinkError(accepted || !routines ? 503 : 409, `The main bot on ${nameHere(deps.link)} can't take this in now.`);
    const device = nameOf(from);
    const joins = arrivals.get(bot)!.joins ?? { into, folder: unusedFolder(into, device) };
    arrivals.set(bot, { ...arrivals.get(bot)!, joins });
    save();
    const takeIn = async () => {
      const parcel = mainBotParcelSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      await takeInMainBot({ dataDir: deps.dataDir, routines, self: api(bot), staged: (upload) => staged(bot, upload) }, { bot, ...joins, on: new Set(on), parcel });
      return parcel;
    };
    const parcel = await takeIn().catch((error: Error) => { throw accepted ? error : new DeviceLinkError(409, error.message); });
    arrivals.set(bot, { from, state: "done", at: Date.now(), joins });
    save();
    deps.parcels.takeOver(main, parcel);
    for (const id of routinesOf(into, on)) switchRoutineOn(routines, id);
    const { files, journal, library } = parcel.memory;
    if (stayedBehind || [parcel.automations, parcel.waits, parcel.files, files, journal, library].some((carried) => carried.length)) {
      const language = conversationLanguage(main.threadId);
      deps.tell(into, [
        serverLine(language, "server.moves.joined", { bot: main.name, device }),
        ...(parcel.files.length ? [serverLine(language, "server.moves.joinedFiles", { folder: joins.folder })] : []),
        ...(stayedBehind ? [serverLine(language, "server.moves.joinedWithout", { list: stayedBehind })] : []),
      ].join("\n"));
    }
    rmSync(file, { force: true });
    closeApi(bot);
  }

  deps.link.handle(moveJoin, async ({ bot, into, on, stayedBehind }, caller) => {
    const going = joining.get(bot) ?? takeInto(bot, into, on, stayedBehind, caller.id).finally(() => joining.delete(bot));
    joining.set(bot, going);
    await going;
    return {};
  });

  deps.link.handle(moveAbandon, async ({ bot }, caller) => {
    const arrival = arrivals.get(bot);
    if (arrival?.from === caller.id && arrival.state === "done") throw new DeviceLinkError(409, "This bot already lives here.");
    if (arrival?.from === caller.id) remove(bot);
    return {};
  });
}
