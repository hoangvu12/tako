import type { BotQueuedMessages } from "../../../packages/shared/wire.ts";
import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { routineRunsFor } from "../routine-run-window.ts";
import type { RoutineRun } from "../routines.ts";

export type AutomationKind = "routine" | "run" | "wait" | "webhook";
type RowKind = AutomationKind | "attempt";
type Row = { id: string };
type Known = Record<RowKind, Map<string, Row>>;
type Lists = Partial<Record<"routines" | "runs" | "waits" | "webhooks" | "attempts", Row[]>>;

export interface AutomationsHere {
  has(kind: AutomationKind, id: string): boolean;
  queues(): BotQueuedMessages;
}

const KEPT_ROWS = 2_000;
const RUNS_WINDOW_MS = 7 * 24 * 60 * 60_000;
const LIST_OF = { routine: "/api/routines", run: "/api/routines", wait: "/api/waits", webhook: "/api/webhooks" } as const;
const FIELDS = { routine: "routines", run: "runs", wait: "waits", webhook: "webhooks", attempt: "attempts" } as const;
const KINDS = Object.keys(FIELDS) as RowKind[];

export function createRemoteAutomations(deps: {
  here: AutomationsHere;
  devices(): WireDevice[];
  read<T>(deviceId: string, path: string): Promise<T>;
  hasBots(deviceId: string): boolean;
}) {
  const known = new Map<string, Known>();
  const queues = new Map<string, BotQueuedMessages>();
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
  const learn = (deviceId: string, lists: Lists) => {
    for (const kind of KINDS) {
      const list = lists[FIELDS[kind]];
      if (!list) continue;
      const rows = rowsOf(deviceId)[kind];
      if (kind !== "run") rows.clear();
      for (const row of list.toReversed()) keep(rows, row);
    }
  };
  const holder = (kind: AutomationKind, id: string) => [...known].find(([, rows]) => rows[kind].has(id))?.[0];

  const lastKnown = (deviceId: string, path: string, query: URLSearchParams): Lists => {
    const rows = rowsOf(deviceId);
    const list = (kind: RowKind) => [...rows[kind].values()].toReversed();
    if (path === LIST_OF.wait) return { waits: list("wait") };
    if (path === LIST_OF.webhook) return { webhooks: list("webhook"), attempts: list("attempt") };
    const runs = (list("run") as RoutineRun[]).sort((a, b) => b.scheduledFor - a.scheduledFor);
    const between = (from = -Infinity, to = Infinity) => runs.filter((run) => run.scheduledFor >= from && run.scheduledFor < to);
    return { routines: list("routine"), runs: routineRunsFor(between, query) };
  };

  const holdsAny = (deviceId: string) => deps.hasBots(deviceId) || Object.values(rowsOf(deviceId)).some((rows) => rows.size > 0);
  /** The other Devices worth asking or naming: an offline one that is not known to hold anything is neither. */
  const others = () => deps.devices().filter((device) => device.online || holdsAny(device.id));

  async function readAll(path: string, query = new URLSearchParams()): Promise<{ lists: Lists[]; missing: WireDevice[] }> {
    const search = query.size ? `?${query}` : "";
    const missing: WireDevice[] = [];
    const lists = await Promise.all(others().map(async (device) => {
      const answer = device.online ? await deps.read<Lists>(device.id, `${path}${search}`).catch(() => null) : null;
      if (answer) {
        learn(device.id, answer);
        return answer;
      }
      missing.push(device);
      return lastKnown(device.id, path, query);
    }));
    return { lists, missing };
  }

  const queued = (): BotQueuedMessages => Object.assign({}, ...queues.values(), deps.here.queues());

  return {
    queued,
    others,
    async merged(path: string, query: URLSearchParams): Promise<(body: unknown) => unknown> {
      const { lists, missing } = await readAll(path, query);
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
    /** The Device holding this one, null when it is this Device, or the Devices that could not be asked. */
    async holderOf(kind: AutomationKind, id: string): Promise<string | null | { notAsked: WireDevice[] }> {
      if (deps.here.has(kind, id)) return null;
      const found = holder(kind, id);
      if (found) return found;
      const { missing } = await readAll(LIST_OF[kind]);
      return holder(kind, id) ?? { notAsked: missing };
    },
    async sync(deviceId: string): Promise<void> {
      const part = (path: string) => deps.read<Lists & { botQueuedMessages?: BotQueuedMessages }>(deviceId, path).catch(() => ({} as Lists & { botQueuedMessages?: BotQueuedMessages }));
      const [chat, ...lists] = await Promise.all([part("/api/bots?messages=0"), part(`/api/routines?since=${Date.now() - RUNS_WINDOW_MS}`), part("/api/waits"), part("/api/webhooks")]);
      if (chat!.botQueuedMessages) queues.set(deviceId, chat!.botQueuedMessages);
      for (const list of lists) learn(deviceId, list);
    },
    /** What this Device's apps are told of another Device's frame, null for nothing, undefined when it is no automation's. */
    relayed(deviceId: string, payload: Record<string, unknown>): Record<string, unknown> | null | undefined {
      const rows = rowsOf(deviceId);
      const changed = (kind: RowKind, field: string) => {
        const row = payload[field] as Row;
        if (kind !== "attempt" && deps.here.has(kind, row.id)) return null;
        keep(rows[kind], row);
        return payload;
      };
      const gone = (kind: AutomationKind, id: unknown) => {
        rows[kind].delete(String(id));
        return deps.here.has(kind, String(id)) || holder(kind, String(id)) ? null : payload;
      };
      switch (payload.kind) {
        case "waits": return payload;
        case "routine": return changed("routine", "routine");
        case "routine.run": return changed("run", "run");
        case "routine.deleted": return gone("routine", payload.routineId);
        case "webhook": return changed("webhook", "webhook");
        case "webhook.attempt": return changed("attempt", "attempt");
        case "webhook.deleted": return gone("webhook", payload.webhookId);
        case "bot.queued":
          queues.set(deviceId, payload.queues as BotQueuedMessages);
          return { ...payload, queues: queued() };
        default: return undefined;
      }
    },
    /** This Device deleted its copy of a routine that another Device holds now, as after a move. */
    heldElsewhere: (payload: Record<string, unknown>) =>
      (payload.kind === "routine.deleted" && Boolean(holder("routine", String(payload.routineId)))) || (payload.kind === "webhook.deleted" && Boolean(holder("webhook", String(payload.webhookId)))),
  };
}
