import { useEffect, useState } from "react";
import type { RailPlace, RailState } from "../../../desktop/cloud-rail.mjs";

const NONE: RailState = { places: [], add: { link: false, address: false } };
let current: RailState = NONE;
let started = false;
const listeners = new Set<(state: RailState) => void>();

function bridge() {
  const workspaces = typeof window === "undefined" ? undefined : window.takoDesktop?.workspaces;
  return workspaces?.places ? workspaces : undefined;
}

export function refreshPlaces(): Promise<void> {
  const workspaces = bridge();
  if (!workspaces?.places) return Promise.resolve();
  return workspaces.places().then((next) => {
    current = next && Array.isArray(next.places) ? next : NONE;
    for (const listener of listeners) listener(current);
  }, () => {});
}

function start() {
  if (started) return;
  started = true;
  bridge()?.onChanged?.(() => void refreshPlaces());
  window.addEventListener("focus", () => void refreshPlaces());
  void refreshPlaces();
}

export function usePlaces(): RailState {
  const [state, setState] = useState<RailState>(current);
  useEffect(() => {
    if (!bridge()) return;
    listeners.add(setState);
    start();
    setState(current);
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}

export type PlaceRemoveOutcome = "removed" | "failed";

export async function removePlace(id: string): Promise<PlaceRemoveOutcome> {
  const answer = await bridge()?.remove?.(id).catch(() => null);
  if (answer?.outcome === "removed") void refreshPlaces();
  return answer?.outcome ?? "failed";
}

export type { RailPlace, RailState };
