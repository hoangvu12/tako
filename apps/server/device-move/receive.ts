import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import type { AutoChoice } from "../computers/auto-computer.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { RoutineManager } from "../routines.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";
import type { WebhookManager } from "../webhooks.ts";
import { moveInRefusal } from "../team-move-in.ts";
import { moveAbandon, moveBegin, moveDone, movePart, moveRequest, nameHere, PARCEL_UPLOAD } from "./link-routes.ts";
import type { MovedOutEntries } from "./moved-out.ts";
import type { Parcels } from "./parcel.ts";
import { openSelfApi, type SelfApi, type SelfSessions } from "./self-api.ts";

export interface ReceiveDeps {
  link: Pick<DeviceLink, "id" | "devices" | "handle">;
  store: Pick<Store, "ownBot" | "patchBot" | "deleteBot" | "arriving">;
  routines(): Pick<RoutineManager, "listRoutines" | "update"> | null;
  webhooks(): Pick<WebhookManager, "update"> | null;
  sessions: SelfSessions;
  loopbackUrl: string;
  dataDir: string;
  keepAutoChoice(botId: string, choice: AutoChoice): void;
  movedOut: Pick<MovedOutEntries, "get" | "remove">;
  parcels: Pick<Parcels, "unpack">;
  tell(botId: string, text: string): void;
}

const arrivalSchema = z.object({ from: z.string(), state: z.enum(["arriving", "done"]), at: z.number() });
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

  deps.link.handle(moveBegin, async ({ bot }, caller) => {
    const arrival = arrivals.get(bot);
    if (arrival?.state === "arriving" && arrival.from === caller.id) return { acceptsParcel: true as const };
    if (deps.store.ownBot(bot)) throw new DeviceLinkError(409, `${nameHere(deps.link)} already has this bot.`);
    arrivals.set(bot, { from: caller.id, state: "arriving", at: Date.now() });
    save();
    return { acceptsParcel: true as const };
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
    const routines = deps.routines();
    for (const key of on) {
      const id = /^routine:([\w-]{1,128})$/u.exec(key)?.[1];
      const routine = id ? routines?.listRoutines().find((held) => held.id === id && held.botId === bot) : undefined;
      if (routine && !routine.enabled && routines!.update(routine.id, { enabled: true })) switched++;
    }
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

  deps.link.handle(moveAbandon, async ({ bot }, caller) => {
    const arrival = arrivals.get(bot);
    if (arrival?.from === caller.id && arrival.state === "done") throw new DeviceLinkError(409, "This bot already lives here.");
    if (arrival?.from === caller.id) remove(bot);
    return {};
  });
}
