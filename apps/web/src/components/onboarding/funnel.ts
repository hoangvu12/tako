import { BEAT_ORDER, type BeatId } from "@/lib/onboarding";
import { freeFallback } from "../../../../../packages/shared/ai-ranking";

export const FUNNEL_STEPS = BEAT_ORDER;
export type FunnelStep = BeatId;

export interface FunnelFacts {
  aiFound?: boolean;
  skillsFound?: boolean;
}

export function funnelSteps(facts: FunnelFacts): FunnelStep[] {
  const shown: Record<FunnelStep, boolean> = { welcome: true, ai: !facts.aiFound, skills: facts.skillsFound === true };
  return FUNNEL_STEPS.filter((step) => shown[step]);
}

export function nextStep(steps: readonly FunnelStep[], at: FunnelStep): FunnelStep | null {
  const index = steps.indexOf(at);
  return index >= 0 && index + 1 < steps.length ? steps[index + 1]! : null;
}

export function previousStep(steps: readonly FunnelStep[], at: FunnelStep): FunnelStep | null {
  const index = steps.indexOf(at);
  return index > 0 ? steps[index - 1]! : null;
}

interface AiTileInstance {
  instanceId: string;
  driverKind: string;
  access?: string;
  unknownDriver?: true;
  found?: true;
  snapshot: { state: string; authenticated?: boolean; freeFallback?: boolean; authenticationUnavailableReason?: string };
}

export type AiTileId = "chatgpt" | "claude" | "grok" | "antigravity" | "cursor" | "copilot" | "openrouter" | "local";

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

export const AI_TILES: ReadonlyArray<{ id: AiTileId; label: string }> = TILES.map(({ id, label }) => ({ id, label }));

export function tileMatches(id: AiTileId, instance: { instanceId: string; driverKind: string }): boolean {
  const tile = TILES.find((one) => one.id === id);
  return Boolean(tile && (tile.ids.includes(instance.instanceId) || tile.drivers.includes(instance.driverKind)));
}

export interface AiTile<Instance> {
  id: AiTileId;
  label: string;
  instance: Instance;
  candidates: Instance[];
}

export function aiTiles<Instance extends AiTileInstance>(instances: readonly Instance[], ready: (instance: Instance) => boolean,
  usable: (instance: Instance) => boolean = (instance) => !instance.snapshot.authenticationUnavailableReason): AiTile<Instance>[] {
  const tiles: AiTile<Instance>[] = [];
  const known = instances.filter((instance) => !instance.unknownDriver);
  for (const tile of TILES) {
    const byId = tile.ids.map((id) => known.find((instance) => instance.instanceId === id)).filter(Boolean) as Instance[];
    const byDriver = known.filter((instance) => tile.drivers.includes(instance.driverKind) && !byId.includes(instance));
    const candidates = [...byId, ...byDriver];
    const instance = candidates.find(ready) ?? candidates.find(usable) ?? candidates[0];
    if (instance) tiles.push({ id: tile.id, label: tile.label, instance, candidates: [instance, ...candidates.filter((other) => other !== instance)] });
  }
  return tiles;
}

export function aiTileOf(instance: { instanceId: string; driverKind: string }): AiTileId | undefined {
  return TILES.find((one) => one.ids.includes(instance.instanceId) || one.drivers.includes(instance.driverKind))?.id;
}

export function aiName(instance: { instanceId: string; driverKind: string; displayName: string }): string {
  const tile = TILES.find((one) => one.ids.includes(instance.instanceId) || one.drivers.includes(instance.driverKind));
  return tile && tile.id !== "local" ? tile.label : instance.displayName;
}

export function autoConnects<Instance extends { instanceId: string; found?: true }>(instances: readonly Instance[], ready: (instance: Instance) => boolean,
  failed: readonly string[] = []): Instance[] {
  return instances.filter((instance) => instance.found === true && ready(instance) && !failed.includes(instance.instanceId));
}

export function freeModel<Instance extends AiTileInstance>(instances: readonly Instance[], ready: (instance: Instance) => boolean): Instance | undefined {
  return instances.find((instance) => ready(instance) && freeFallback(instance));
}
