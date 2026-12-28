import type { BotQueuedMessages } from "../../../packages/shared/wire.ts";
import type { WireDevice } from "../../../packages/shared/device-link.ts";
import type { DeviceReads } from "./reads.ts";
import { routineRunsFor } from "../routine-run-window.ts";
import type { RoutineRun } from "../routines.ts";

export type AutomationKind = "routine" | "run" | "wait" | "webhook";
type RowKind = AutomationKind | "attempt";
type Row = { id: string; botId?: unknown };
type Known = Record<RowKind, Map<string, Row>>;
type Lists = Partial<Record<"routines" | "runs" | "waits" | "webhooks" | "attempts", Row[]>>;

export interface AutomationsHere {
  ids(kind: AutomationKind): string[];
  queues(): BotQueuedMessages;
}

const KEPT_ROWS = 2_000;
const WHOLE_LIST = "";
const RUNS_WINDOW_MS = 7 * 24 * 60 * 60_000;
const LIST_OF = { routine: "/api/routines", run: "/api/routines", wait: "/api/waits", webhook: "/api/webhooks" } as const;
const FIELDS = { routine: "routines", run: "runs", wait: "waits", webhook: "webhooks", attempt: "attempts" } as const;
const KINDS = Object.keys(FIELDS) as RowKind[];
const LISTED_WHOLE = ["routine", "wait", "webhook"] as const;

export function createRemoteAutomations(deps: {
  selfId: string;
  here: AutomationsHere;
  devices(): WireDevice[];
  read<T>(deviceId: string, path: string): Promise<T>;
  reads: DeviceReads;
  hasBots(deviceId: string): boolean;
  botOwner(botId: string): string | undefined;
}) {
  const known = new Map<string, Known>();
  const isHere = (kind: AutomationKind, id: string) => deps.here.ids(kind).includes(id);
  const queues = new Map<string, BotQueuedMessages>();
  const controls = new Map<string, Record<string, unknown>>();
  const changedByFrame = new Map<string, Map<string, number>>();
  let clock = 0;
  const linked = <T>(kept: Map<string, T>): Array<[string, T]> => {
    const ids = new Set(deps.devices().map((device) => device.id));
    return [...kept].filter(([deviceId]) => ids.has(deviceId));
  };
  const rowsOf = (deviceId: string): Known => {
    let rows = known.get(deviceId);
    if (!rows) known.set(deviceId, rows = { routine: new Map(), run: new Map(), wait: new Map(), webhook: new Map(), attempt: new Map() });
    return rows;
  };
  const keep = (rows: Map<string, Row>, row: Row) => {
    rows.delete(row.id);
    rows.set(row.id, row);
    if (rows.size > KEPT_ROWS) rows.delete(rows.keys().next().value!);
  };
  const noteChange = (deviceId: string, kind: RowKind, id: string) => {
    let changes = changedByFrame.get(deviceId);
    if (!changes) changedByFrame.set(deviceId, changes = new Map());
    changes.delete(`${kind} ${id}`);
    changes.set(`${kind} ${id}`, ++clock);
    if (changes.size > KEPT_ROWS) changes.delete(changes.keys().next().value!);
  };
  const learnFrom = (deviceId: string) => {
    const askedAt = clock;
    return (lists: Lists) => {
      const newerByFrame = (kind: RowKind, id: string) => (changedByFrame.get(deviceId)?.get(`${kind} ${id}`) ?? 0) > askedAt;
      for (const kind of KINDS) {
        const list = lists[FIELDS[kind]];
        if (!list || newerByFrame(kind, WHOLE_LIST)) continue;
        const rows = rowsOf(deviceId)[kind];
        if (kind !== "run") for (const id of rows.keys()) if (!newerByFrame(kind, id)) rows.delete(id);
        for (const row of list.toReversed()) if (!newerByFrame(kind, row.id)) keep(rows, row);
      }
    };
  };
  const isLeftoverOnOfflineDevice = (deviceId: string, row: Row) => {
    const owner = deps.botOwner(String(row.botId));
    return owner !== undefined && owner !== deviceId && !deps.devices().some((device) => device.id === deviceId && device.online);
  };
  const listedRows = (deviceId: string, kind: (typeof LISTED_WHOLE)[number]) => [...rowsOf(deviceId)[kind].values()].filter((row) => !isLeftoverOnOfflineDevice(deviceId, row));
  const holder = (kind: AutomationKind, id: string) => {
    const listing = linked(known).flatMap(([deviceId, rows]) => { const row = rows[kind].get(id); return row && !isLeftoverOnOfflineDevice(deviceId, row) ? [{ deviceId, row }] : []; });
    return (listing.find(({ deviceId, row }) => deps.botOwner(String(row.botId)) === deviceId) ?? listing[0])?.deviceId;
  };

  const lastKnownOf = (deviceId: string, path: string, query: URLSearchParams): Lists => {
    const rows = rowsOf(deviceId);
    const whole = (kind: (typeof LISTED_WHOLE)[number]) => listedRows(deviceId, kind).toReversed();
    if (path === LIST_OF.wait) return { waits: whole("wait") };
    if (path === LIST_OF.webhook) return { webhooks: whole("webhook"), attempts: [...rows.attempt.values()].toReversed() };
    const runs = ([...rows.run.values()] as RoutineRun[]).toReversed().sort((a, b) => b.scheduledFor - a.scheduledFor);
    const between = (from = -Infinity, to = Infinity) => runs.filter((run) => run.scheduledFor >= from && run.scheduledFor < to);
    return { routines: whole("routine"), runs: routineRunsFor(between, query) };
  };

  const holdsAny = (deviceId: string) => deps.hasBots(deviceId) || Object.values(rowsOf(deviceId)).some((rows) => rows.size > 0);
  const onlineOrHolding = () => deps.devices().filter((device) => device.online || holdsAny(device.id));

  async function readAll(path: string, query: URLSearchParams, atOnce: boolean): Promise<{ lists: Lists[]; missing: WireDevice[] }> {
    const search = query.size ? `?${query}` : "";
    const devices = onlineOrHolding();
    const kinds = LISTED_WHOLE.filter((kind) => LIST_OF[kind] === path);
    const before = kinds.map((kind) => ({ kind, ids: [...deps.here.ids(kind), ...linked(known).flatMap(([deviceId]) => listedRows(deviceId, kind).map((row) => row.id))] }));
    const read = await Promise.all(devices.map(async (device) => {
      const { missing } = await deps.reads.soon<Lists>(device, `${path}${search}`, { atOnce, learn: learnFrom(device.id), lastKnown: () => lastKnownOf(device.id, path, query) });
      return { device, missing };
    }));
    const mayHaveMoved = before.some(({ kind, ids }) => ids.some((id) => !isHere(kind, id) && !holder(kind, id)));
    if (mayHaveMoved) await Promise.all(read.filter(({ missing }) => !missing).map(({ device }) => {
      deps.reads.changedThere(device.id);
      return deps.reads.now<Lists>(device, `${path}${search}`, learnFrom(device.id));
    }));
    return { lists: devices.map((device) => lastKnownOf(device.id, path, query)), missing: read.filter(({ missing }) => missing).map(({ device }) => device) };
  }

  const queued = (): BotQueuedMessages => Object.assign({}, ...linked(queues).map(([, queued]) => queued), deps.here.queues());

  return {
    queued,
    computerControl: (): Record<string, unknown> => Object.assign({}, ...linked(controls).map(([, held]) => held)),
    onlineOrHolding,
    async merged(path: string, query: URLSearchParams, atOnce: boolean): Promise<(body: unknown) => unknown> {
      const { lists, missing } = await readAll(path, query, atOnce);
      return (body) => {
        const own = body as Lists;
        const together: Record<string, unknown> = { ...own, missingDevices: missing.map(({ id, name }) => ({ id, name })) };
        for (const field of Object.values(FIELDS)) {
          if (!Array.isArray(own[field])) continue;
          const rows = new Map(own[field].map((row) => [row.id, row]));
          for (const row of lists.flatMap((list) => list[field] ?? [])) if (!rows.has(row.id)) rows.set(row.id, row);
          together[field] = [...rows.values()];
        }
        if (Array.isArray(together.runs)) together.runs = (together.runs as RoutineRun[]).sort((a, b) => b.scheduledFor - a.scheduledFor);
        return together;
      };
    },
    forgetUnlinked(): string[] {
      const kept = new Set([...linked(known), ...linked(queues), ...linked(controls)].map(([deviceId]) => deviceId));
      const gone = [...new Set([...known.keys(), ...queues.keys(), ...controls.keys()])].filter((deviceId) => !kept.has(deviceId));
      for (const deviceId of gone) for (const remembered of [known, queues, controls, changedByFrame]) remembered.delete(deviceId);
      return gone;
    },
    async holderOf(kind: AutomationKind, id: string): Promise<string | { notAsked: WireDevice[] }> {
      if (isHere(kind, id)) return deps.selfId;
      const found = holder(kind, id);
      if (found && kind !== "wait") return found;
      const asked = await Promise.all(onlineOrHolding().map(async (device) => ({ device, answer: await deps.reads.now<Lists>(device, LIST_OF[kind], learnFrom(device.id)) })));
      const silent = asked.filter(({ answer }) => !answer).map(({ device }) => device);
      const listing = holder(kind, id);
      const lastKnownWait = kind === "wait" && (!listing || silent.some((device) => device.id === listing)) ? linked(known).map(([, rows]) => rows.wait.get(id)).find(Boolean) : undefined;
      return (lastKnownWait && deps.botOwner(String(lastKnownWait.botId))) ?? listing ?? { notAsked: silent };
    },
    async sync(deviceId: string): Promise<void> {
      const learn = learnFrom(deviceId);
      type Part = Lists & { botQueuedMessages?: BotQueuedMessages; computerControl?: Record<string, unknown> };
      const part = (path: string) => deps.read<Part>(deviceId, path).catch((): Part => ({}));
      const [chat, ...lists] = await Promise.all([part("/api/bots?messages=0"), part(`/api/routines?since=${Date.now() - RUNS_WINDOW_MS}`), part("/api/waits"), part("/api/webhooks")]);
      if (chat!.botQueuedMessages) queues.set(deviceId, chat!.botQueuedMessages);
      if (chat!.computerControl) controls.set(deviceId, chat!.computerControl);
      for (const list of lists) learn(list);
    },
    relayed(deviceId: string, payload: Record<string, unknown>): Record<string, unknown> | "drop" | "not-an-automation" {
      const rows = rowsOf(deviceId);
      const changed = (kind: RowKind, field: string) => {
        const row = payload[field] as Row;
        noteChange(deviceId, kind, row.id);
        keep(rows[kind], row);
        return kind !== "attempt" && isHere(kind, row.id) ? "drop" : payload;
      };
      const gone = (kind: AutomationKind, id: unknown) => {
        noteChange(deviceId, kind, String(id));
        rows[kind].delete(String(id));
        return isHere(kind, String(id)) || holder(kind, String(id)) ? "drop" : payload;
      };
      switch (payload.kind) {
        case "waits":
          noteChange(deviceId, "wait", WHOLE_LIST);
          rows.wait = new Map((payload.waits as Row[]).toReversed().map((wait) => [wait.id, wait]));
          return payload;
        case "routine": return changed("routine", "routine");
        case "routine.run": return changed("run", "run");
        case "routine.deleted": return gone("routine", payload.routineId);
        case "webhook": return changed("webhook", "webhook");
        case "webhook.attempt": return changed("attempt", "attempt");
        case "webhook.deleted": return gone("webhook", payload.webhookId);
        case "bot.queued":
          queues.set(deviceId, payload.queues as BotQueuedMessages);
          return { ...payload, queues: queued() };
        case "computer-control": {
          const { botId, held, helpReason, help } = payload;
          controls.set(deviceId, { ...controls.get(deviceId), [String(botId)]: { held, helpReason, ...(help ? { help } : {}) } });
          return "not-an-automation";
        }
        default: return "not-an-automation";
      }
    },
    isDeletionOfMovedAutomation: (payload: Record<string, unknown>) =>
      (payload.kind === "routine.deleted" && Boolean(holder("routine", String(payload.routineId)))) || (payload.kind === "webhook.deleted" && Boolean(holder("webhook", String(payload.webhookId)))),
  };
}
