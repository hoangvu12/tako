import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const COMPUTER_LINGER_MS = 2 * 60_000;
export const COMPUTER_LINGER_MAX = 2;

interface Lingering {
  botId: string;
  node: ReactNode;
  box: HTMLDivElement;
  owner: HTMLElement | null;
  releaseNow: boolean;
  leftAt: number | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const screens = new Map<string, Lingering>();
const listeners = new Set<() => void>();
let snapshot: readonly Lingering[] = [];
let parking: HTMLElement | null = null;
let hosts = 0;
const publish = () => { snapshot = [...screens.values()]; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function release(botId: string): void {
  const screen = screens.get(botId);
  if (!screen) return;
  if (screen.timer) clearTimeout(screen.timer);
  screens.delete(botId);
  screen.box.remove();
  publish();
}

function show(botId: string, node: ReactNode, slot: HTMLElement, releaseNow: boolean): void {
  let screen = screens.get(botId);
  if (!screen) {
    screen = { botId, node, box: document.createElement("div"), owner: null, releaseNow, leftAt: null, timer: null };
    screen.box.dataset.computerLinger = botId;
    screens.set(botId, screen);
  }
  if (screen.timer) clearTimeout(screen.timer);
  screen.timer = null;
  screen.leftAt = null;
  screen.owner = slot;
  screen.releaseNow = releaseNow;
  screen.node = node;
  screen.box.style.width = "";
  slot.appendChild(screen.box);
  publish();
}

function update(botId: string, node: ReactNode, slot: HTMLElement, releaseNow: boolean): void {
  const screen = screens.get(botId);
  if (!screen || screen.owner !== slot) return;
  screen.releaseNow = releaseNow;
  if (screen.node === node) return;
  screen.node = node;
  publish();
}

function leave(botId: string, slot: HTMLElement): void {
  const screen = screens.get(botId);
  if (!screen || screen.owner !== slot) return;
  screen.owner = null;
  if (screen.releaseNow || !parking) return release(botId);
  screen.box.style.width = `${screen.box.getBoundingClientRect().width}px`;
  parking.appendChild(screen.box);
  screen.leftAt = Date.now();
  screen.timer = setTimeout(() => release(botId), COMPUTER_LINGER_MS);
  const parked = [...screens.values()].filter((one) => one.leftAt !== null).sort((a, b) => a.leftAt! - b.leftAt!);
  for (const oldest of parked.slice(0, Math.max(0, parked.length - COMPUTER_LINGER_MAX))) release(oldest.botId);
}

export function computerLingering(botId: string): boolean {
  return screens.has(botId);
}

export function forgetLingeringComputers(): void {
  for (const botId of screens.keys()) release(botId);
}

export function ComputerLingerHost() {
  const shown = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const park = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    parking = park.current;
    hosts += 1;
    publish();
    return () => {
      hosts -= 1;
      parking = null;
      forgetLingeringComputers();
    };
  }, []);
  return (
    <>
      <div ref={park} aria-hidden="true" inert data-computer-linger-parking=""
        style={{ position: "fixed", top: 0, left: -10_000, visibility: "hidden", pointerEvents: "none", contain: "layout paint" }} />
      {shown.map((screen) => createPortal(screen.node, screen.box, screen.botId))}
    </>
  );
}

const hosted = () => hosts > 0;

export function LingeringScreen({ botId, releaseNow, children }: { botId: string; releaseNow: boolean; children: ReactNode }) {
  const withHost = useSyncExternalStore(subscribe, hosted, () => false);
  const slot = useRef<HTMLDivElement>(null);
  const latest = useRef({ children, releaseNow });
  latest.current = { children, releaseNow };
  useLayoutEffect(() => {
    const hostSlot = slot.current;
    if (!withHost || !hostSlot) return;
    show(botId, latest.current.children, hostSlot, latest.current.releaseNow);
    return () => leave(botId, hostSlot);
  }, [withHost, botId]);
  useLayoutEffect(() => { if (withHost && slot.current) update(botId, children, slot.current, releaseNow); });
  return withHost ? <div ref={slot} /> : <>{children}</>;
}
