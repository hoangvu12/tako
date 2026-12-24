import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { savedHere } from "@/lib/saved";

const preference = "duskbot.frameMeter";
const history = "duskbot.slowFrames";
const listeners = new Set<() => void>();
export const screenLabels = { chat: "composer.mention.chat", side: "side.label", settings: "settings.title", dialog: "ambient.demo.window" } as const;
type SlowFrame = { at: number; ms: number; screen: keyof typeof screenLabels; source: string; trigger: string; script: number; layout: number };
let enabled = false;
try { enabled = savedHere().getItem(preference) === "1"; } catch {}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useMeterEnabled() {
  return useSyncExternalStore(subscribe, () => enabled, () => false);
}

export function toggleMeter() {
  enabled = !enabled;
  try { savedHere().setItem(preference, enabled ? "1" : "0"); } catch {}
  for (const listener of listeners) listener();
}

let frames: SlowFrame[] | undefined;
function recent() {
  if (!frames) {
    try {
      const stored = JSON.parse(savedHere().getItem(history) ?? "[]");
      if (Array.isArray(stored)) frames = stored.filter(row => row && Object.hasOwn(screenLabels, row.screen) && [row.at, row.ms, row.layout, row.script].every(Number.isFinite) && typeof row.source === "string" && typeof row.trigger === "string").slice(0, 50);
    } catch {}
  }
  return frames ??= [];
}

export function useSlowFrames() {
  return useSyncExternalStore(subscribe, recent, () => []);
}

export function clearFrames() {
  frames = [];
  try { savedHere().removeItem(history); } catch {}
  for (const listener of listeners) listener();
}

interface FrameScript {
  duration: number;
  forcedStyleAndLayoutDuration: number;
  sourceURL: string;
  sourceCharPosition: number;
  invoker: string;
  invokerType: string;
}
interface AnimationFrame extends PerformanceEntry { scripts: FrameScript[]; styleAndLayoutStart: number }

function triggerOf(script: FrameScript) {
  if (script.invokerType === "event-listener") return /\.on(click|dblclick|pointerdown|pointerup|pointermove|mousedown|mouseup|mousemove|scroll|wheel|keydown|keyup|input|change|focus|blur|message|load|resize)$/.exec(script.invoker)?.[1] ?? "event";
  if (script.invoker.startsWith("Window.requestAnimationFrame")) return "requestAnimationFrame";
  if (/^Window.set(Timeout|Interval)/.test(script.invoker)) return "timer";
  return script.invokerType === "resolve-promise" || script.invokerType === "reject-promise" ? "promise" : "callback";
}

function summarize(frame: AnimationFrame): SlowFrame {
  let script = 0, layout = frame.styleAndLayoutStart ? Math.max(0, frame.startTime + frame.duration - frame.styleAndLayoutStart) : 0;
  let longest: FrameScript | undefined;
  for (const item of frame.scripts) {
    const forced = item.forcedStyleAndLayoutDuration ?? 0;
    layout += forced;
    script += Math.max(0, item.duration - forced);
    if (!longest || item.duration > longest.duration) longest = item;
  }
  const url = longest?.sourceURL && URL.parse(longest.sourceURL, location.href);
  const chunk = url && url.origin === location.origin && /^\/assets\/([\w.-]+)\.js$/.exec(url.pathname)?.[1];
  const source = chunk && longest ? `${chunk.slice(0, 60)}:${longest.sourceCharPosition}` : "";
  const screen = document.querySelector("[data-settings-rail-group]") ? "settings" : document.querySelector("[data-settings-sheet],dialog[open]") ? "dialog" : document.querySelector('[data-panel-slot="open"]') ? "side" : "chat";
  return { at: Math.round(performance.timeOrigin + frame.startTime), ms: Math.round(frame.duration), screen, source, trigger: longest ? triggerOf(longest) : "", script: Math.round(script), layout: Math.round(layout) };
}

export function FrameMeter() {
  const enabled = useMeterEnabled();
  useEffect(() => {
    if (!enabled) return;
    const observer = new PerformanceObserver(list => {
      const entries = list.getEntries().map(entry => summarize(entry as AnimationFrame));
      frames = [...entries.reverse(), ...recent()].slice(0, 50);
      try { savedHere().setItem(history, JSON.stringify(frames)); } catch {}
      for (const listener of listeners) listener();
    });
    if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")) observer.observe({ type: "long-animation-frame" });
    let last = 0, start = 0, count = 0, request = 0;
    const samples: { time: number; ms: number }[] = [];
    function tick(time: number) {
      if (last) {
        samples.push({ time, ms: time - last });
        count++;
      } else start = time;
      last = time;
      if (time - start >= 500) {
        while (samples[0] && samples[0].time < time - 5000) samples.shift();
        const peak = Math.round(samples.reduce((max, s) => Math.max(max, s.ms), 0));
        const fps = Math.round(count * 1000 / (time - start));
        for (const meter of document.querySelectorAll("[data-frame-meter]")) {
          meter.firstElementChild!.textContent = `${fps} FPS`;
          meter.lastElementChild!.textContent = t("settings.frameMeter.slowest", { ms: peak });
        }
        start = time;
        count = 0;
      }
      request = requestAnimationFrame(tick);
    }
    function reset() { last = count = samples.length = 0; }
    document.addEventListener("visibilitychange", reset);
    request = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      document.removeEventListener("visibilitychange", reset);
    };
  }, [enabled]);
  return null;
}

export function FrameReadout() {
  const enabled = useMeterEnabled();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const meter = ref.current;
    if (!enabled || !meter) return;
    const row = meter.parentElement!;
    const identity = row.querySelector<HTMLElement>("[data-chathead-identity]")!;
    const pill = identity.querySelector<HTMLElement>("[data-chathead-group], [data-chathead-pill]") ?? identity;
    const fit = () => {
      const room = pill.getBoundingClientRect().left - row.getBoundingClientRect().left - 8;
      meter.style.width = `${Math.max(0, room)}px`;
    };
    const observer = new ResizeObserver(fit);
    for (const el of [row, identity, pill]) observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, [enabled]);
  return enabled ? <div ref={ref} className="pointer-events-none absolute left-0 @container/meter overflow-hidden in-[[inert]]:hidden">
    <div data-frame-meter="" className="hidden w-fit items-center gap-2 whitespace-nowrap text-[11px] font-medium text-ink-secondary tabular-nums select-none @min-[54px]/meter:flex">
      <span /> <span className="hidden @min-[158px]/meter:inline" />
    </div>
  </div> : null;
}
