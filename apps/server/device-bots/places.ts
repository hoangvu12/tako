import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { ON_DEVICE_PARAM } from "../../../packages/shared/device-link.ts";
import { whyNotOnline } from "../device-link/link.ts";
import type { RouteContext } from "../routes/table.ts";
import { bodyOf } from "./answers.ts";
import type { createRemoteAutomations } from "./automations.ts";
import type { MergedAnswer, Named, policyFor } from "./policy.ts";

export type Holders = ReadonlyMap<string, string>;
export type Place = { device: string } | { answer: MergedAnswer; holders: Holders } | { refused: { status: number; error: string } };
type Held = { field: Named; id: string; device?: string; refusal?: string; notAsked: readonly WireDevice[] };

const NAMED_BODY_BYTES = 8 * 1024 * 1024;
const AN_ID = /^[\w-]+$/;
const refused = (status: number, error: string): Place => ({ refused: { status, error } });
export const isRead = (method: string) => method === "GET" || method === "HEAD";

export function createPlaces(deps: {
  selfId: string;
  devices(): WireDevice[];
  home(): string | null;
  listsUnread(): boolean;
  listsIncomplete(): boolean;
  readLists(): Promise<void>;
  guestHere(botId: string): boolean;
  madeThere(id: string): string | undefined;
  askMoved(ids: readonly string[]): Promise<{ refusal?: string; holder?: string; livesOn?: string }>;
  lastHolder(subject: "bot" | "thread", id: string): string | undefined;
  automations: Pick<ReturnType<typeof createRemoteAutomations>, "holderOf">;
}) {
  const { selfId, devices } = deps;
  const deviceOf = (deviceId: string) => devices().find((device) => device.id === deviceId);
  const nameOf = (deviceId: string) => deviceOf(deviceId)?.name ?? "That device";

  const linked = (deviceId: string | undefined) => (deviceId !== undefined && deviceOf(deviceId) ? deviceId : undefined);

  function holderNow(subject: "bot" | "thread", id: string): string | undefined {
    return linked(deps.lastHolder(subject, id) ?? deps.madeThere(id));
  }

  async function whoHas(subject: "bot" | "thread", id: string): Promise<{ device?: string; refusal?: string }> {
    if (!holderNow(subject, id) && deps.listsIncomplete()) await deps.readLists();
    const device = holderNow(subject, id);
    if (!device || deviceOf(device)!.online) return { device };
    const { holder = device, refusal } = await deps.askMoved([id]);
    return { device: holder, refusal };
  }

  async function held(field: Named, id: string): Promise<Held> {
    const { subject } = field;
    if (subject === "bot" || subject === "thread") {
      return { field, id, ...await whoHas(subject, id), notAsked: [] };
    }
    const found = await deps.automations.holderOf(subject, id);
    const device = typeof found === "string" ? found : linked(deps.madeThere(id));
    return typeof found === "string" || device ? { field, id, device, notAsked: [] } : { field, id, notAsked: devices().filter((device) => found.notAsked.some((one) => one.id === device.id)) };
  }

  async function namedIn(fields: readonly Named[], ctx: RouteContext, params: Record<string, string>): Promise<Held[]> {
    const body = fields.some((field) => field.in === "body") ? await bodyOf(ctx.req, NAMED_BODY_BYTES) : {};
    return Promise.all(fields.flatMap((field) => {
      const id = field.in === "path" ? decodeURIComponent(params[field.field]!) : field.in === "query" ? ctx.url.searchParams.get(field.field) : body[field.field];
      if (field.onlyWhenBody && body[field.onlyWhenBody.field] !== field.onlyWhenBody.is) return [];
      return (Array.isArray(id) ? id : [id]).flatMap((one) => (typeof one === "string" && one.trim() ? [held(field, one)] : []));
    }));
  }

  const unknown = ({ field: { subject }, id, notAsked }: Held): Place => {
    if (!AN_ID.test(id)) return refused(400, `That is not a ${subject} id, so nothing was changed.`);
    if (notAsked.length) return refused(404, `No device that answered has this ${subject}. ${notAsked.map(whyNotOnline).join(" ")}`);
    return deps.listsUnread() ? refused(503, `Home can't be reached, so dusk can't tell which device has this ${subject}. Nothing was changed.`) : refused(404, `No linked device has this ${subject}, so nothing was changed.`);
  };
  const elsewhere = ({ field, device }: Held, asked: string, method: string): Place =>
    refused(409, `This ${field.subject} is on ${nameOf(device!)}, not on ${nameOf(asked)}${isRead(method) ? "." : ", so nothing was changed."}`);
  const writtenForNobody = (named: readonly Held[], method: string) => (isRead(method) ? undefined : named.find(({ field, device }) => !device && field.in === "body" && field.subject !== "thread"));

  async function movedFromLists(named: readonly Held[], method: string): Promise<{ refusal?: string; livesOn?: string }> {
    if (isRead(method)) return {};
    const refusal = named.find((one) => one.refusal)?.refusal;
    const ids = named.filter(({ device }) => !device).map(({ id }) => id);
    return refusal || !ids.length ? { refusal } : deps.askMoved(ids);
  }

  async function homeOrHere({ req }: RouteContext): Promise<Place> {
    const { bots } = await bodyOf(req);
    const home = deviceOf(deps.home() ?? "");
    if (!Array.isArray(bots) || bots.every((id) => holderNow("bot", String(id)) === selfId) || !home || home.self || (home.online && !deps.listsUnread())) return { device: selfId };
    return refused(503, `${home.online ? `${home.name} is not answering` : whyNotOnline(home).slice(0, -1)}. It is Home and keeps this, so nothing was changed.`);
  }

  return {
    holderNow,
    whoHas,
    async placeOf(found: ReturnType<typeof policyFor>, ctx: RouteContext): Promise<Place> {
      const chosen = ctx.url.searchParams.get(ON_DEVICE_PARAM);
      if (!found) return { device: chosen ?? selfId };
      const { policy, params } = found;
      if (policy.to === "home-for-bots-elsewhere") {
        const place = await homeOrHere(ctx);
        return "device" in place && chosen ? { device: chosen } : place;
      }
      if (policy.to === "owner" && policy.onDeviceDecides && chosen) return { device: chosen };

      const named = await namedIn(policy.to === "owner" ? policy.by : policy.names ?? [], ctx, params);
      const moved = await movedFromLists(named, ctx.method);
      if (moved.refusal) return refused(409, moved.refusal);
      const nobodys = writtenForNobody(named, ctx.method);
      if (nobodys) return unknown(nobodys);
      const known = named.filter(({ device }) => device);

      if (policy.to === "several") {
        const stray = chosen && known.find(({ device }) => device !== chosen);
        if (stray) return elsewhere(stray, chosen, ctx.method);
        return chosen && !known.length ? { device: chosen } : { answer: policy.answer, holders: new Map(known.map(({ id, device }) => [id, device!])) };
      }

      if (!named.length && policy.otherwise && !chosen) return { answer: policy.otherwise, holders: new Map() };
      const owner = known.at(0);
      if (chosen && owner && owner.device !== chosen) return elsewhere(owner, chosen, ctx.method);
      const unasked = !owner && !chosen && named.find(({ notAsked }) => notAsked.length);
      if (unasked) return unknown(unasked);
      const device = owner?.device ?? chosen ?? selfId;
      if (!owner && !chosen) {
        const guest = !isRead(ctx.method) && named.find(({ field, id }) => field.subject === "bot" && deps.guestHere(id));
        return guest ? unknown(guest) : { device: linked(moved.livesOn) ?? device };
      }
      const next = await namedIn(policy.mustShareHolderWith ?? [], ctx, params);
      const lost = writtenForNobody(next, ctx.method);
      if (lost) return unknown(lost);
      if (!next[0] || next[0].device === device) return { device };
      return refused(409, `This ${policy.by[0]!.subject} is on ${nameOf(device)}, and that ${next[0].field.subject} is on ${nameOf(next[0].device!)}. Make a new one there instead; nothing was changed.`);
    },
    async forThisDeviceOnly(found: ReturnType<typeof policyFor>, ctx: RouteContext): Promise<Place> {
      if (!found || isRead(ctx.method) || found.policy.to === "home-for-bots-elsewhere") return { device: selfId };
      const named = await namedIn(((found.policy.to === "owner" ? found.policy.by : found.policy.names) ?? []).filter((field) => field.in === "body" && (field.subject === "bot" || field.subject === "thread")), ctx, found.params);
      const stray = named.some(({ field }) => field.subject === "thread") ? undefined : named.find(({ device }) => device !== selfId);
      if (!stray) return { device: selfId };
      return stray.device ? elsewhere(stray, selfId, ctx.method) : unknown(stray);
    },
  };
}
