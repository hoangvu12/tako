import { isDeepStrictEqual } from "node:util";

import { isRecord } from "../../packages/shared/json.ts";
import type { AppEventListing } from "../../packages/shared/connected-apps.ts";
import type { Routine, RoutineAppEvent, RoutineProbe } from "../../packages/shared/routines.ts";
import type { AppDoor } from "./app-door/door.ts";
import type { AppActions } from "./app-actions/contract.ts";
import type { InstantEvents } from "../../packages/shared/instant-events.ts";
import type { EventBaseline, RoutineEvents } from "./routine-events.ts";
import { cleanProbe } from "./routine-quiet.ts";
import { scriptInWords } from "./routine-script.ts";

const SCHEDULE = { type: "interval", everyMinutes: 5 };

export interface EventRequestDeps {
  actions: Pick<AppActions, "events" | "describeEvent">;
  appName(app: string): string;
  choices: AppDoor["eventChoices"];
  events: Pick<RoutineEvents, "start">;
  instant(): Promise<InstantEvents>;
}

interface Proposal { action: string; routine?: unknown; changes?: unknown }
type Fields = { probe?: RoutineProbe | null; schedule?: unknown };
export interface PreparedEvent { event: RoutineAppEvent; started?: EventBaseline; hooksBase?: string; starts: string }

const sameWords = (one: string, other: unknown): boolean => typeof other === "string" && one.trim().toLowerCase() === other.trim().toLowerCase();
const inWords = (value: unknown): string => typeof value === "string" ? value : JSON.stringify(value);

const TURN_ON = 'tako_action with action "events.set-instant" and input {"on":true} turns on instant events; the person is asked where their settings say so.';

function whyUnreachable({ on, address, allowAt, trouble }: InstantEvents): string | null {
  if (address) return null;
  if (!on) return `Instant events is off. ${TURN_ON}`;
  return allowAt ? `Instant events is on, but Tailscale has to allow it once: the person opens ${allowAt} and allows it. Give them that link.` : `Instant events is on, but apps can't reach Tako: ${trouble}`;
}

export function eventRefusal({ label, way }: AppEventListing, app: string): string | null {
  if (way === "owner") return `${app} sends "${label}" only to whoever made its app, so Tako can't start on it. Use a schedule with a check of kind script instead.`;
  if (way === "by-hand") return `${app} tells of "${label}" only at an address set in its own settings. Use when=webhook, and put its address there yourself.`;
  return null;
}

export async function prepareEvent<P extends Proposal>(deps: EventRequestDeps, { botId, proposal, existing, outside }: { botId: string; proposal: P; existing?: Routine; outside: boolean }): Promise<{ error: string } | { proposal: P; prepared?: PreparedEvent }> {
  const key = proposal.action === "create" ? "routine" : "changes";
  const fields = proposal[key] as Fields | undefined;
  if (!isRecord(fields)) return { proposal };
  const before = existing?.probe?.kind === "event" ? existing.probe : undefined;
  const { probe } = fields;
  if (before && fields.schedule !== undefined && probe !== null) return { error: "This automation starts on an app event, not at a time. To put it on a time instead, send clear_check with the schedule." };
  if (before && probe === null && fields.schedule === undefined) return { error: "Without its app event this automation needs a schedule: send one along." };
  if (before && probe?.kind === "script") return { proposal: { ...proposal, [key]: { ...fields, probe: { ...before, code: probe.code } } } };
  if (probe?.kind === "script") {
    const script = scriptInWords(probe, existing?.probe);
    return "error" in script ? script : { proposal: { ...proposal, [key]: { ...fields, probe: script } } };
  }
  if (probe?.kind !== "event") return { proposal };
  if (outside) return { error: "Work that came from outside can't make an automation start on an app event." };
  try {
    const { event: asked, code } = cleanProbe(probe) as RoutineProbe & { event: RoutineAppEvent };
    const app = deps.appName(asked.app), listing = deps.actions.events(asked.app).find((one) => one.name === asked.name);
    if (!listing) return { error: `Tako has no event "${asked.name}" in "${asked.app}". Look for it with find_app_actions and events true; names are exact.` };
    const refused = eventRefusal(listing, app);
    if (refused) return { error: refused };
    const { hooksBase, missing } = listing.way === "push" ? await reachable(deps) : { hooksBase: undefined, missing: null };
    if (missing && code === undefined) return { error: `${app} can't be asked for "${listing.label}", it only calls an address. ${missing} Then create this again. Or send check {"kind":"script","code":"..."} along, a script that reads what is new there, as the automations skill shows: then it starts within about a minute without instant events.` };
    const event = await withSettings(deps, botId, asked);
    const started = listing.way === "check" ? await deps.events.start(botId, event) : undefined;
    const starts = started ? `Tako asks ${app} about once a minute and starts it for each new one, so within about a minute, while this computer is on. What is there now doesn't count. ${app} can't tell Tako of this by itself, so nothing makes it faster.`
      : hooksBase ? `right away: ${app} tells Tako the moment it happens. ${code === undefined ? "What happens while Tako is off may be lost, since not every app sends it again. A script beside the event (check of kind script) would catch it up." : "What happens while Tako is off your script finds once it is back."}`
      : `your script reads ${app} about once a minute, so within about a minute, while this computer is on. It could start right away: ${missing}`;
    return { proposal: { ...proposal, [key]: { ...fields, schedule: SCHEDULE, probe: { kind: "event", url: "", event, ...(code ? { code } : {}) } } }, prepared: { event, started, hooksBase, starts } };
  } catch (error) {
    return { error: `Nothing was saved: ${(error as Error).message}` };
  }
}

async function reachable(deps: EventRequestDeps): Promise<{ hooksBase?: string; missing: string | null }> {
  try {
    const instant = await deps.instant();
    return { ...(instant.address ? { hooksBase: instant.address } : {}), missing: whyUnreachable(instant) };
  } catch (error) {
    return { missing: `Whether instant events is on couldn't be asked: ${(error as Error).message}` };
  }
}

async function withSettings(deps: EventRequestDeps, botId: string, event: RoutineAppEvent): Promise<RoutineAppEvent> {
  const { properties = {}, required = [] } = await deps.actions.describeEvent(event.app, event.name) as { properties?: Record<string, { title?: string; choices?: boolean }>; required?: string[] };
  const input = { ...event.input }, how = `read_app_action with app "${event.app}" and event "${event.name}" shows its settings.`;
  const unknown = Object.keys(input).find((name) => !Object.hasOwn(properties, name)), missing = required.find((name) => input[name] === undefined);
  if (unknown || missing) throw new Error(`${unknown ? `the event has no setting "${unknown}"` : `the event needs "${missing}"`}. ${how}`);
  const shown: NonNullable<RoutineAppEvent["shown"]> = [];
  for (const [name, given] of Object.entries(input)) {
    const setting = properties[name]!;
    const found = setting.choices && !Array.isArray(given)
      ? (await deps.choices(botId, { ...event, input }, name)).find((one) => isDeepStrictEqual(one.value, given) || (typeof given === "string" && sameWords(one.label, given))) : undefined;
    if (found) input[name] = found.value;
    shown.push({ label: setting.title ?? name, value: found?.label ?? inWords(given), ...(found ? { field: name } : {}) });
  }
  const { input: _asked, shown: _before, ...rest } = event;
  return { ...rest, ...(shown.length ? { input, shown } : {}) };
}
