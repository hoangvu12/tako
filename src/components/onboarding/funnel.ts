// The first-run funnel's order and its AI grid, kept free of React so both can be tested on their own.
import { BEAT_ORDER, type BeatId } from "@/lib/onboarding";
import { freeFallback } from "../../../shared/ai-ranking";

export const FUNNEL_STEPS = BEAT_ORDER;
export type FunnelStep = BeatId;

export interface FunnelFacts {
  /** the hello screen; false for a server opened from the desktop app, whose person has already met dusk bot there */
  hello?: boolean;
  /** an AI of the person's own is signed in here: it is connected in the background and the run goes on without the AI step */
  aiFound?: boolean;
}

/** The screens this person gets, in order: the hello, then the one AI choice (free models or a plan they have). Where the
 * bots live, what other apps hold, the phone and the Mac's permissions are raised in the chat when they are needed. */
export function funnelSteps(facts: FunnelFacts): FunnelStep[] {
  return FUNNEL_STEPS.filter((step) => (step === "welcome" ? facts.hello !== false : !facts.aiFound));
}

/** Where Next goes from `at`; null is the chat. */
export function nextStep(steps: readonly FunnelStep[], at: FunnelStep): FunnelStep | null {
  const index = steps.indexOf(at);
  return index >= 0 && index + 1 < steps.length ? steps[index + 1]! : null;
}

/** Back goes one screen back. */
export function previousStep(steps: readonly FunnelStep[], at: FunnelStep): FunnelStep | null {
  const index = steps.indexOf(at);
  return index > 0 ? steps[index - 1]! : null;
}

interface AiTileInstance {
  instanceId: string;
  driverKind: string;
  access?: string;
  unknownDriver?: true;
  /** found on this computer and never chosen: the server passes it over until the person picks it */
  found?: true;
  snapshot: { state: string; authenticated?: boolean; freeFallback?: boolean; authenticationUnavailableReason?: string };
}

export type AiTileId = "chatgpt" | "claude" | "grok" | "antigravity" | "cursor" | "copilot" | "openrouter" | "local";

/** The grid's AIs, by what people call them, and the instances that are each one (the first listed wins). */
const TILES: ReadonlyArray<{ id: AiTileId; label: string; ids: readonly string[]; drivers: readonly string[] }> = [
  { id: "chatgpt", label: "ChatGPT", ids: ["chatgpt", "codex"], drivers: ["codex"] },
  { id: "claude", label: "Claude", ids: ["claude"], drivers: [] },
  { id: "grok", label: "Grok", ids: ["grok", "xaiApi"], drivers: ["grokAgent"] },
  { id: "antigravity", label: "Antigravity", ids: ["antigravity", "gemini"], drivers: ["antigravityAgent", "geminiAgent"] },
  { id: "cursor", label: "Cursor", ids: ["cursor"], drivers: ["cursorAgent"] },
  { id: "copilot", label: "GitHub Copilot", ids: ["githubCopilot"], drivers: ["copilotAgent"] },
  { id: "openrouter", label: "OpenRouter", ids: ["openrouter"], drivers: [] },
  { id: "local", label: "Local model", ids: ["openaiCompat"], drivers: [] },
];

/** The grid's eight AIs, in order, by name: the first run always shows all eight, whatever the server lists. */
export const AI_TILES: ReadonlyArray<{ id: AiTileId; label: string }> = TILES.map(({ id, label }) => ({ id, label }));

/** Whether an instance is this card's AI (by its id, else its driver). */
export function tileMatches(id: AiTileId, instance: { instanceId: string; driverKind: string }): boolean {
  const tile = TILES.find((one) => one.id === id);
  return Boolean(tile && (tile.ids.includes(instance.instanceId) || tile.drivers.includes(instance.driverKind)));
}

export interface AiTile<Instance> {
  id: AiTileId;
  label: string;
  instance: Instance;
  /** Every instance that is this AI, best first: the one shown, then the ones a connect falls back to. */
  candidates: Instance[];
}

/** The grid, in its fixed order, with only the AIs this app can connect here (never one whose driver this build lacks). `usable`: whether one can be connected
 * here (a ChatGPT plan sign-in a hosted cloud can't take is passed over for the Codex one). */
export function aiTiles<Instance extends AiTileInstance>(instances: readonly Instance[], ready: (instance: Instance) => boolean,
  usable: (instance: Instance) => boolean = (instance) => !instance.snapshot.authenticationUnavailableReason): AiTile<Instance>[] {
  const tiles: AiTile<Instance>[] = [];
  const known = instances.filter((instance) => !instance.unknownDriver);
  for (const tile of TILES) {
    const byId = tile.ids.map((id) => known.find((instance) => instance.instanceId === id)).filter(Boolean) as Instance[];
    const byDriver = known.filter((instance) => tile.drivers.includes(instance.driverKind) && !byId.includes(instance));
    const candidates = [...byId, ...byDriver];
    // a signed-in one stands for the tile, else the first that can connect here, else the first of its kind
    const instance = candidates.find(ready) ?? candidates.find(usable) ?? candidates[0];
    if (instance) tiles.push({ id: tile.id, label: tile.label, instance, candidates: [instance, ...candidates.filter((other) => other !== instance)] });
  }
  return tiles;
}

/** The grid's card for this AI, so a sign-in elsewhere opens the same connect flow. */
export function aiTileOf(instance: { instanceId: string; driverKind: string }): AiTileId | undefined {
  return TILES.find((one) => one.ids.includes(instance.instanceId) || one.drivers.includes(instance.driverKind))?.id;
}

/** What people call this AI: the grid's name for it ("ChatGPT", not "ChatGPT plan"), else its own. */
export function aiName(instance: { instanceId: string; driverKind: string; displayName: string }): string {
  const tile = TILES.find((one) => one.ids.includes(instance.instanceId) || one.drivers.includes(instance.driverKind));
  return tile && tile.id !== "local" ? tile.label : instance.displayName;
}

/** The AIs found on this computer that the first run connects by itself (marked as the person's own on this computer's
 * server): signed in and ready, never one whose test message went unanswered (the AI step shows that one, with why). */
export function autoConnects<Instance extends { instanceId: string; found?: true }>(instances: readonly Instance[], ready: (instance: Instance) => boolean,
  failed: readonly string[] = []): Instance[] {
  return instances.filter((instance) => instance.found === true && ready(instance) && !failed.includes(instance.instanceId));
}

/** The ready free model, if there is one: a way to start now and connect a better AI later. */
export function freeModel<Instance extends AiTileInstance>(instances: readonly Instance[], ready: (instance: Instance) => boolean): Instance | undefined {
  return instances.find((instance) => ready(instance) && freeFallback(instance));
}
