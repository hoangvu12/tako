import { join } from "node:path";
import { z } from "zod";

import type { HomeView } from "../../../packages/shared/home.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { listChanged } from "../list-changes.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { staysBehindSchema, staysBehindText } from "../device-move/stays-behind.ts";
import type { PlannedHome } from "../routes/home-plan.ts";
import { same, type AgreedVersions, type SharedDoc } from "./docs.ts";
import { createSealer } from "./seal.ts";
import type { HomeState } from "./vault.ts";

export const SYNC_MS = 2_000;
export const REFUSED_AGAIN_MS = 60_000;

const approvedLists = z.record(z.string(), staysBehindSchema);
export type ApprovedLists = z.infer<typeof approvedLists>;
const approvalSchema = z.object({ at: z.number(), lists: approvedLists });
type Approval = z.infer<typeof approvalSchema>;
const NOTHING_APPROVED: Approval = { at: 0, lists: {} };

const choice = z.object({ home: z.string().nullable(), at: z.number(), approval: approvalSchema.optional() });
const homeWhich = linkRoute("home-which", z.object({}), choice);
const homeSet = linkRoute("home-set", choice.extend({ home: z.string().min(1) }), choice);
export const homePull = linkRoute("home-pull", z.object({ key: z.string(), versions: z.record(z.string(), z.number()) }),
  choice.extend({ key: z.string(), docs: z.record(z.string(), z.object({ version: z.number(), sealed: z.string() })), timesLost: z.record(z.string(), z.number()).default({}), handed: z.record(z.string(), z.number()).default({}) }));
const homeNews = linkRoute("home-news", z.object({}), z.object({}));
const seenSchema = z.record(z.string(), z.string());
const homePush = linkRoute("home-push",
  z.object({ key: z.string(), docs: z.record(z.string(), z.object({ sealed: z.string(), seen: seenSchema.nullable() })) }),
  z.object({ docs: z.record(z.string(), z.object({ version: z.number(), taken: z.enum(["replaced", "merged", "refused", "later"]) })) }));

const stateSchema = z.object({
  home: z.string().nullable().default(null),
  at: z.number().default(0),
  versions: z.record(z.string(), z.number()).default({}),
  agreed: z.record(z.string(), z.string()).default({}),
  seen: z.record(z.string(), seenSchema).default({}),
  pending: z.record(z.string(), z.object({ stamp: z.string() })).default({}),
  joinedHome: z.array(z.string()).default([]),
  unreadable: z.array(z.string()).default([]),
  timesLost: z.record(z.string(), z.number()).default({}),
  restoredAt: z.number().default(0),
  approval: approvalSchema.default(NOTHING_APPROVED),
});
type State = z.infer<typeof stateSchema>;

const load = (file: string): State => readSavedStateOrEmpty(file, stateSchema, stateSchema.parse({}));

export const savedHome = (dataDir: string): string | null => load(join(dataDir, "home.json")).home;

/** After a restore, so Home does not take what the backup left out for deleted: this device's things are added to Home's instead. */
export function joinHomeAfresh(dataDir: string, thisDevice: string | undefined): void {
  const file = join(dataDir, "home.json");
  const saved = load(file);
  const homeRestored: State = { ...saved, restoredAt: Date.now() };
  const thisDeviceJoinsAgain: State = stateSchema.parse({ home: saved.home, at: saved.at, approval: saved.approval });
  writeFileAtomicIfChanged(file, `${JSON.stringify(saved.home === thisDevice ? homeRestored : thisDeviceJoinsAgain, null, 2)}\n`);
}


export function startHome(deps: { dataDir: string; link: DeviceLink; docs: SharedDoc[]; planFor(home: string): Promise<PlannedHome>; synced?(): void; now?(): number }): { routes: RouteHandler; state(): HomeState; reachable(): boolean; versionOnHome(name: string): number | undefined; home(): string | null; chosenAt(): number; approval(): Approval; holdsForHome(): boolean; soon(): void } {
  const { link, docs } = deps;
  const now = deps.now ?? Date.now;
  const file = join(deps.dataDir, "home.json");
  const state = load(file);
  const sealer = createSealer();
  let reachable = false;
  let handed: Record<string, number> = {};
  const refused = new Map<string, { stamp: string; at: number }>();

  const save = () => writeFileAtomicIfChanged(file, `${JSON.stringify(state, null, 2)}\n`);
  const isHome = () => state.home === link.id;
  const homeReachable = () => isHome() || (state.home !== null && reachable);
  const asShown = () => JSON.stringify([state.home, homeReachable(), state.approval.at]);
  let announcedHome = asShown();
  function announceHome(): void {
    const shown = asShown();
    if (shown === announcedHome) return;
    announcedHome = shown;
    listChanged("home");
  }
  const timesLostOrRestored = () => ({ ...state.timesLost, ...Object.fromEntries(docs.filter((doc) => doc.joinsAgainAfterHomeRestore).map(({ name }) => [name, (state.timesLost[name] ?? 0) + state.restoredAt])) });
  const stampOf = (doc: SharedDoc) => { try { return doc.stamp(); } catch { return null; } };
  const readOf = (doc: SharedDoc) => { try { return { value: doc.read() }; } catch { return null; } };

  function joinAgain(name: string): void {
    state.joinedHome = state.joinedHome.filter((joined) => joined !== name);
    for (const known of [state.agreed, state.versions, state.seen]) delete known[name];
  }

  function lost(name: string): void {
    if (state.unreadable.includes(name)) return;
    state.unreadable.push(name);
    if (isHome()) state.timesLost[name] = (state.timesLost[name] ?? 0) + 1;
    else joinAgain(name);
  }

  function notice(): void {
    let changed = false;
    for (const doc of docs) {
      const stamp = stampOf(doc);
      if (stamp === null) { lost(doc.name); continue; }
      state.unreadable = state.unreadable.filter((name) => name !== doc.name);
      if (stamp === state.agreed[doc.name]) { delete state.pending[doc.name]; continue; }
      if (isHome()) {
        state.versions[doc.name] = (state.versions[doc.name] ?? 0) + 1;
        state.agreed[doc.name] = stamp;
        changed = true;
      } else if (doc.handToHome) delete state.pending[doc.name];
      else state.pending[doc.name] = { stamp };
    }
    if (changed) tellDevices();
  }

  function tellDevices(): void {
    for (const device of link.devices()) if (!device.self && device.online) void link.call(device.id, homeNews, {}, { timeoutMs: 5_000 }).catch(() => {});
  }

  function adopt(home: string | null, at: number): boolean {
    if (at <= state.at || home === state.home) return false;
    Object.assign(state, { home, at, versions: {}, agreed: {}, seen: {}, pending: {}, joinedHome: [], unreadable: [], timesLost: {}, approval: NOTHING_APPROVED });
    reachable = false;
    handed = {};
    save();
    return true;
  }

  async function become(previous: string | null): Promise<void> {
    if (previous) {
      const answer = await link.call(previous, homePull, { key: sealer.publicKey, versions: {} }, { timeoutMs: 15_000 }).catch(() => null);
      for (const doc of docs) {
        const sent = answer?.docs[doc.name];
        const own = readOf(doc);
        if (!sent || !own) continue;
        try {
          const merged = doc.merge(sealer.open(sent.sealed, answer!.key), own.value);
          if (!same(merged, own.value)) doc.write(merged, true);
        } catch (error) {
          console.warn(`home: could not take ${doc.name} from the previous Home: ${(error as Error).message}`);
        }
      }
    }
    notice();
    save();
  }

  async function choose(home: string, at: number, approval = NOTHING_APPROVED): Promise<void> {
    const previous = state.home;
    const adopted = adopt(home, at);
    if (state.home === home && approval.at > state.approval.at) {
      state.approval = approval;
      save();
    }
    if (adopted && home === link.id) await become(previous);
    announceHome();
  }

  async function askPeers(): Promise<void> {
    const peers = link.devices().filter((peer) => !peer.self && peer.online);
    const answers = await Promise.all(peers.map((peer) => link.call(peer.id, homeWhich, {}, { timeoutMs: 2_000 }).catch(() => null)));
    const newestFirst = answers.flatMap((answer) => (answer?.home ? [{ ...answer, home: answer.home }] : [])).sort((a, b) => b.at - a.at);
    for (const { home, at, approval } of newestFirst) await choose(home, at, approval);
  }

  async function sync(home: string): Promise<void> {
    const versions = { ...state.versions, ...Object.fromEntries(docs.filter((doc) => doc.handToHome).map((doc) => [doc.name, Number.MAX_SAFE_INTEGER])) };
    const answer = await link.call(home, homePull, { key: sealer.publicKey, versions }, { timeoutMs: 10_000 }).catch(() => null);
    reachable = answer !== null;
    if (!answer || state.home !== home) return;
    if (answer.home) await choose(answer.home, answer.at, answer.approval);
    if (answer.home !== home) return;
    handed = answer.handed;
    for (const { name } of docs) {
      const times = answer.timesLost[name] ?? 0;
      if (times === (state.timesLost[name] ?? 0)) continue;
      state.timesLost[name] = times;
      joinAgain(name);
    }
    notice();
    for (const doc of docs) {
      const sent = answer.docs[doc.name];
      if (!sent || doc.handToHome || state.pending[doc.name] || state.unreadable.includes(doc.name) || !state.joinedHome.includes(doc.name)) continue;
      try {
        const value = sealer.open(sent.sealed, answer.key);
        doc.write(value, state.versions[doc.name] === undefined);
        if (doc.seen) state.seen[doc.name] = doc.seen(value);
      } catch (error) {
        console.warn(`home: could not keep Home's ${doc.name}: ${(error as Error).message}`);
        continue;
      }
      state.versions[doc.name] = sent.version;
      state.agreed[doc.name] = stampOf(doc) ?? "";
    }
    const outgoing: z.input<typeof homePush.input>["docs"] = {};
    const sentStamps: Record<string, string> = {};
    const sentSeen: Record<string, AgreedVersions> = {};
    const handedOver = new Set<string>();
    for (const doc of docs) {
      const change = state.pending[doc.name];
      const own = (doc.handToHome ? doc.handToHome.heldHere() : change) && readOf(doc);
      if (!own) continue;
      const refusal = refused.get(doc.name);
      if (change && refusal?.stamp === change.stamp && now() - refusal.at < REFUSED_AGAIN_MS) continue;
      outgoing[doc.name] = { sealed: sealer.seal(own.value, answer.key), seen: state.joinedHome.includes(doc.name) ? state.seen[doc.name] ?? {} : null };
      if (doc.handToHome) { handedOver.add(doc.name); continue; }
      sentStamps[doc.name] = change!.stamp;
      if (doc.seen) sentSeen[doc.name] = doc.seen(own.value);
    }
    if (Object.keys(outgoing).length) {
      const pushed = await link.call(home, homePush, { key: sealer.publicKey, docs: outgoing }).catch(() => null);
      reachable = pushed !== null;
      if (!pushed || state.home !== home) return;
      for (const [name, result] of Object.entries(pushed.docs)) {
        if (result.taken === "later") continue;
        if (handedOver.has(name)) {
          if (result.taken !== "refused") docs.find((doc) => doc.name === name)!.handToHome!.clearHere();
          continue;
        }
        if (result.taken === "refused") {
          refused.set(name, { stamp: sentStamps[name]!, at: now() });
          continue;
        }
        if (state.pending[name]?.stamp === sentStamps[name]) delete state.pending[name];
        state.agreed[name] = sentStamps[name]!;
        if (!state.joinedHome.includes(name)) state.joinedHome.push(name);
        if (sentSeen[name]) state.seen[name] = sentSeen[name];
        if (result.taken === "replaced") state.versions[name] = result.version;
        else soon();
      }
    }
    save();
  }

  async function tick(): Promise<void> {
    if (isHome()) {
      notice();
      save();
    }
    if (!state.home || isHome() || !reachable) await askPeers();
    if (state.home && !isHome()) await sync(state.home);
  }

  link.handle(homeWhich, async () => ({ home: state.home, at: state.at, approval: state.approval }));
  link.handle(homeSet, async ({ home, at, approval }) => {
    await choose(home, at, approval);
    return { home: state.home, at: state.at };
  });
  link.handle(homePull, async ({ key, versions }) => {
    const out: Record<string, { version: number; sealed: string }> = {};
    if (isHome()) {
      notice();
      save();
      for (const doc of docs) {
        const version = state.versions[doc.name] ?? 0;
        const own = version > (versions[doc.name] ?? 0) ? readOf(doc) : null;
        if (own) out[doc.name] = { version, sealed: sealer.seal(own.value, key) };
      }
    }
    return { home: state.home, at: state.at, approval: state.approval, key: sealer.publicKey, docs: out, timesLost: isHome() ? timesLostOrRestored() : {},
      handed: isHome() ? Object.fromEntries(docs.filter((doc) => doc.handToHome).map((doc) => [doc.name, state.versions[doc.name] ?? 0])) : {} };
  });
  link.handle(homePush, async ({ key, docs: sent }) => {
    if (!isHome()) throw new DeviceLinkError(409, "This device is not Home.");
    notice();
    let changed = false;
    const out: Record<string, { version: number; taken: "replaced" | "merged" | "refused" | "later" }> = {};
    for (const doc of docs) {
      const change = sent[doc.name];
      if (!change) continue;
      const version = state.versions[doc.name] ?? 0;
      const here = readOf(doc);
      if (!here || !version) { out[doc.name] = { version, taken: "later" }; continue; }
      const value = sealer.open(change.sealed, key);
      try {
        const next = doc.merge(here.value, value, change.seen ?? undefined);
        if (!same(next, here.value)) {
          doc.write(next, change.seen === null);
          state.versions[doc.name] = version + 1;
          state.agreed[doc.name] = stampOf(doc) ?? "";
          changed = true;
        }
      } catch (error) {
        console.warn(`home: could not take a change to ${doc.name}: ${(error as Error).message}`);
        out[doc.name] = { version, taken: "refused" };
        continue;
      }
      out[doc.name] = { version: state.versions[doc.name]!, taken: same(readOf(doc)?.value, value) ? "replaced" : "merged" };
    }
    save();
    if (changed) tellDevices();
    return { docs: out };
  });

  link.handle(homeNews, async () => {
    soon();
    return {};
  });

  let next: NodeJS.Timeout | undefined, running = false, again = false;
  function soon(): void {
    if (running) { again = true; return; }
    clearTimeout(next);
    next = setTimeout(() => void loop(), 0).unref();
  }
  async function loop(): Promise<void> {
    running = true;
    again = false;
    await tick().catch((error: unknown) => console.warn(`home: sync failed: ${(error as Error).message}`));
    running = false;
    announceHome();
    deps.synced?.();
    next = setTimeout(() => void loop(), again ? 0 : SYNC_MS).unref();
  }
  soon();

  const view = (): HomeView => ({
    home: state.home,
    reachable: homeReachable(),
    devices: link.devices(),
  });

  return {
    state: () => ({ home: state.home, isHome: isHome() }),
    reachable: homeReachable,
    versionOnHome: (name) => (isHome() ? state.versions : handed)[name],
    home: () => state.home,
    chosenAt: () => state.at,
    approval: () => state.approval,
    soon,
    holdsForHome: () => docs.some((doc) => doc.handToHome?.heldHere()),
    routes: async ({ req, res, path, method, json, readBody }) => {
      if (path !== "/api/home") return PASS;
      if (method === "GET") return json(res, 200, view());
      if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
      const body = z.object({ home: z.string().min(1), confirm: z.string().max(64).optional() }).safeParse(await readBody(req, 4_096));
      if (!body.success) return json(res, 400, { error: "send {home}" });
      const target = link.devices().find((one) => one.id === body.data.home);
      if (!target) return json(res, 404, { error: "No such device." });
      const planned = await deps.planFor(target.id);
      if ("error" in planned) return json(res, planned.status, { error: planned.error });
      const { plan, lists } = planned;
      if (plan.confirm && body.data.confirm !== plan.confirm) return json(res, 409, { error: `Some things can't move along: ${staysBehindText(plan.staysBehind)}`, ...plan });
      if (target.id === state.home && !plan.confirm) return json(res, 200, view());
      const at = target.id === state.home ? state.at : Math.max(now(), state.at + 1);
      const approval = { at: Math.max(now(), state.approval.at + 1), lists };
      if (!target.self) {
        try {
          await link.call(target.id, homeSet, { home: target.id, at, approval });
        } catch {
          return json(res, 502, { error: `${target.name} did not answer, so Home did not change.` });
        }
      }
      await choose(target.id, at, approval);
      const others = link.devices().filter((one) => !one.self && one.online && one.id !== target.id);
      await Promise.allSettled(others.map((one) => link.call(one.id, homeSet, { home: target.id, at, approval }, { timeoutMs: 10_000 })));
      return json(res, 200, view());
    },
  };
}
