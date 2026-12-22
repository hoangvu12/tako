import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { whyNotOnline } from "../device-link/link.ts";
import { PASS, type RouteContext } from "../routes/table.ts";
import { ids, type DeviceAnswer } from "./answers.ts";
import type { DeviceName } from "./merge.ts";

interface Placed { id: string; name: string; section?: string }
type Json = Record<string, unknown>;
const parsed = (answer: DeviceAnswer): Json => JSON.parse(answer.bytes.toString("utf8")) as Json;
const encoded = (body: object) => Buffer.from(JSON.stringify(body));
const inSection = (section: string | undefined) => (section ? `in "${section}"` : "in no section");

export async function changeSections(ctx: RouteContext, body: Json, deps: {
  self(): DeviceName;
  others(): WireDevice[];
  holderOf(botId: string): string;
  ask(deviceId: string, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  own(ctx: RouteContext, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  changedThere(deviceId: string): void;
}): Promise<typeof PASS | void> {
  const making = ctx.method === "POST";
  const fields = making ? ["botIds"] : ["addBotIds", "removeBotIds"];
  const self = deps.self();
  const named = [...new Set(fields.flatMap((field) => ids(body[field])))];
  const holders = [...new Set(named.map(deps.holderOf))].sort((a, b) => Number(a === self.id) - Number(b === self.id));
  if (holders.every((holder) => holder === self.id)) return PASS;
  const refuse = (status: number, error: string) => ctx.json(ctx.res, status, { error });
  const away = deps.others().find((device) => holders.includes(device.id) && !device.online);
  if (away) return refuse(503, `${whyNotOnline(away).slice(0, -1)}, so nothing was changed.`);

  const nameOf = (holder: string) => (holder === self.id ? self.name : deps.others().find((device) => device.id === holder)?.name ?? "That device");
  const send = async (holder: string, method: string, path: string, part?: object) => {
    const answer = await (holder === self.id ? deps.own(ctx, method, path, part && encoded(part)) : deps.ask(holder, method, path, part && encoded(part))).catch(() => null);
    if (method !== "GET" && holder !== self.id) deps.changedThere(holder);
    return answer;
  };
  const section = making ? String(body.name ?? "").trim() : ctx.url.searchParams.get("section")?.trim() ?? "";
  const path = `${ctx.path}${ctx.url.search}`;

  const before = new Map<string, Placed[]>();
  const [sections] = await Promise.all([send(self.id, "GET", "/api/sidebar-sections"), ...holders.map(async (holder) => {
    const answer = await send(holder, "GET", "/api/bots?messages=0");
    if (answer?.status === 200) before.set(holder, (parsed(answer).bots as Placed[]).filter((bot) => named.includes(bot.id) && deps.holderOf(bot.id) === holder));
  })]);
  const unread = holders.find((holder) => !before.has(holder));
  if (unread) return refuse(503, `${nameOf(unread)} did not answer, so nothing was changed.`);
  if (sections?.status !== 200) return refuse(sections?.status ?? 503, sections ? String(parsed(sections).error) : `${self.name} did not answer, so nothing was changed.`);
  const sectionIsNew = making && Boolean(section) && !(parsed(sections).sections as string[]).includes(section);

  async function undone(changed: readonly string[], unanswered?: string): Promise<string[]> {
    const left: string[] = [];
    for (const holder of changed.toReversed()) {
      const placed = before.get(holder)!;
      for (const name of new Set(placed.map((bot) => bot.section ?? ""))) {
        const bots = placed.filter((bot) => (bot.section ?? "") === name);
        const answer = await send(holder, "POST", "/api/sidebar-sections", { name, botIds: bots.map((bot) => bot.id) });
        if (answer && answer.status < 300) continue;
        const goesTo = (bot: Placed) => (making || ids(body.addBotIds).includes(bot.id) ? section : "");
        left.push(...bots.map((bot) => `${bot.name} on ${nameOf(holder)} ${holder === unanswered ? "may now be" : "is now"} ${inSection(goesTo(bot))} (it was ${inSection(bot.section)})`));
      }
    }
    if (!sectionIsNew || left.length) return left;
    const answer = await send(self.id, "DELETE", `/api/sidebar-sections?section=${encodeURIComponent(section)}`);
    return answer && (answer.status < 300 || answer.status === 404) ? [] : [`the new section "${section}" is still in the list`];
  }

  const done: string[] = [];
  const bots: unknown[] = [];
  let last: Json = {};
  for (const holder of holders) {
    const part = Object.fromEntries(fields.map((field) => [field, ids(body[field]).filter((id) => deps.holderOf(id) === holder)]));
    const answer = await send(holder, ctx.method, path, { ...body, ...part });
    if (answer && answer.status < 300) {
      last = parsed(answer);
      bots.push(...(last.bots as unknown[]));
      done.push(holder);
      continue;
    }
    const why = answer ? String(parsed(answer).error ?? `it answered ${answer.status}.`).replace(/[^.!?]$/, "$&.") : "it did not answer.";
    const left = await (answer ? undone(done) : undone([...done, holder], holder));
    return refuse(answer?.status ?? 503, `${nameOf(holder)} could not do this: ${why} ${left.length ? `Undoing the rest failed: ${left.join("; ")}.` : "Nothing was changed."}`);
  }
  return ctx.json(ctx.res, 200, { ...last, bots });
}
