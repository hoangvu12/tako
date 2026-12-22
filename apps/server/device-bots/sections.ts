import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { whyNotOnline } from "../device-link/link.ts";
import { PASS, type RouteContext } from "../routes/table.ts";
import { ids, type DeviceAnswer } from "./answers.ts";
import type { DeviceName } from "./merge.ts";
import type { Holders } from "./places.ts";

interface Placed { id: string; name: string; section?: string }
type Json = Record<string, unknown>;
const SECTIONS = "/api/sidebar-sections";
const CHAT = "/api/bots?messages=0";
const parsed = (answer: DeviceAnswer): Json => JSON.parse(answer.bytes.toString("utf8")) as Json;
const encoded = (body: object) => Buffer.from(JSON.stringify(body));
const inSection = (section: string | undefined) => (section ? `in "${section}"` : "in no section");
const ok = (answer: DeviceAnswer | null): answer is DeviceAnswer & { status: 200 | 201 } => answer !== null && answer.status < 300;
const whyOf = (answer: DeviceAnswer | null) => (answer ? String(parsed(answer).error ?? `it answered ${answer.status}.`).replace(/[^.!?]$/, "$&.") : "it did not answer.");

export async function changeSections(ctx: RouteContext, body: Json, holderOf: Holders, deps: {
  self(): DeviceName;
  others(): WireDevice[];
  ask(deviceId: string, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  own(ctx: RouteContext, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  changedThere(deviceId: string): void;
}): Promise<typeof PASS | void> {
  const making = ctx.method === "POST";
  const fields = making ? ["botIds"] : ["addBotIds", "removeBotIds"];
  const self = deps.self();
  const holders = [...new Set(holderOf.values())].sort((a, b) => Number(a === self.id) - Number(b === self.id));
  const wellFormed = fields.every((field) => body[field] === undefined || (Array.isArray(body[field]) && body[field].every((id) => holderOf.has(id))));
  if (!wellFormed || holders.every((holder) => holder === self.id)) return PASS;
  const refuse = (status: number, error: string) => ctx.json(ctx.res, status, { error });
  const away = deps.others().find((device) => holders.includes(device.id) && !device.online);
  if (away) return refuse(503, `${whyNotOnline(away).slice(0, -1)}, so nothing was changed.`);

  const nameOf = (holder: string) => (holder === self.id ? self.name : deps.others().find((device) => device.id === holder)?.name ?? "That device");
  const send = async (holder: string, method: string, path: string, part?: object) => {
    const answer = await (holder === self.id ? deps.own(ctx, method, path, part && encoded(part)) : deps.ask(holder, method, path, part && encoded(part))).catch(() => null);
    if (method !== "GET" && holder !== self.id) deps.changedThere(holder);
    return answer;
  };
  const partFor = (holder: string) => ({ ...body, ...Object.fromEntries(fields.map((field) => [field, ids(body[field]).filter((id) => holderOf.get(id) === holder)])) });
  const section = making ? String(body.name ?? "").trim() : ctx.url.searchParams.get("section")?.trim() ?? "";
  const path = `${ctx.path}${ctx.url.search}`;

  if (holders.includes(self.id)) {
    const checked = await send(self.id, ctx.method, path, { ...partFor(self.id), checkOnly: true });
    if (!ok(checked)) return refuse(checked?.status ?? 503, `${self.name} could not do this: ${whyOf(checked)} Nothing was changed.`);
  }

  const sectionsNow = async () => {
    const answer = await send(self.id, "GET", SECTIONS);
    return ok(answer) ? parsed(answer).sections as string[] : null;
  };
  const before = new Map<string, Placed[]>();
  const [sections] = await Promise.all([sectionsNow(), ...holders.map(async (holder) => {
    const answer = await send(holder, "GET", CHAT);
    if (ok(answer)) before.set(holder, (parsed(answer).bots as Placed[]).filter((bot) => holderOf.get(bot.id) === holder));
  })]);
  const unread = holders.find((holder) => !before.has(holder));
  if (unread) return refuse(503, `${nameOf(unread)} did not answer, so nothing was changed.`);
  if (!sections) return refuse(503, "The sections could not be read, so nothing was changed.");
  const sectionIsNew = making && Boolean(section) && !sections.includes(section);
  const goesTo = (bot: Placed) => (making || ids(body.addBotIds).includes(bot.id) ? section : "");

  async function newSectionIsStillListed(): Promise<boolean> {
    const online = [self.id, ...deps.others().filter((device) => device.online).map((device) => device.id)];
    const free = await Promise.all(online.map(async (device) => {
      const answer = await send(device, "GET", CHAT);
      if (!ok(answer)) return false;
      const { bots, groups = [] } = parsed(answer) as { bots: Placed[]; groups?: Placed[] };
      return ![...bots, ...groups].some((one) => one.section === section);
    }));
    if (free.includes(false)) return true;
    const dropped = await send(self.id, "DELETE", `${SECTIONS}?section=${encodeURIComponent(section)}&onlyEmpty=1`);
    return !ok(dropped) && dropped?.status !== 404;
  }

  async function undo(written: readonly string[], unanswered?: string): Promise<string> {
    const failed: string[] = [];
    const changedSince: string[] = [];
    const stillThere = await sectionsNow();
    for (const holder of written.toReversed()) {
      const moved = before.get(holder)!.filter((bot) => (bot.section ?? "") !== goesTo(bot));
      for (const move of new Set(moved.map((bot) => JSON.stringify([bot.section ?? "", goesTo(bot)])))) {
        const [from, to] = JSON.parse(move) as [string, string];
        const bots = moved.filter((bot) => (bot.section ?? "") === from && goesTo(bot) === to);
        const answer = from && stillThere && !stillThere.includes(from) ? null : await send(holder, "POST", SECTIONS, { name: from, botIds: bots.map((bot) => bot.id), onlyFrom: to });
        if (!ok(answer)) {
          failed.push(...bots.map((bot) => `${bot.name} on ${nameOf(holder)} ${holder === unanswered ? "may now be" : "is now"} ${inSection(to)} (it was ${inSection(from)})`));
          continue;
        }
        for (const kept of (parsed(answer).kept as Placed[]).filter((bot) => (bot.section ?? "") !== from)) {
          changedSince.push(`${bots.find((bot) => bot.id === kept.id)!.name} on ${nameOf(holder)} was changed meanwhile and is now ${inSection(kept.section)}`);
        }
      }
    }
    if (sectionIsNew && !failed.length && await newSectionIsStillListed()) failed.push(`the new section "${section}" is still in the list`);
    if (failed.length) return `Undoing the rest failed: ${[...failed, ...changedSince].join("; ")}.`;
    return changedSince.length ? `The rest was undone, but ${changedSince.join("; ")}.` : "Nothing was changed.";
  }

  const done: string[] = [];
  const bots: unknown[] = [];
  let last: Json = {};
  for (const holder of holders) {
    const answer = await send(holder, ctx.method, path, partFor(holder));
    if (ok(answer)) {
      last = parsed(answer);
      bots.push(...(last.bots as unknown[]));
      done.push(holder);
      continue;
    }
    const outcome = await (answer && answer.status < 500 ? undo(done) : undo([...done, holder], holder));
    return refuse(answer?.status ?? 503, `${nameOf(holder)} could not do this: ${whyOf(answer)} ${outcome}`);
  }
  return ctx.json(ctx.res, 200, { ...last, bots });
}
