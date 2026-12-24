import { useEffect, useRef, useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";

const preference = "duskbot.frameMeter";
const history = "duskbot.slowFrames";
const listeners = new Set<() => void>();
const screens = ["composer.mention.chat", "side.label", "settings.title"] as const;
type SlowFrame = { at: number; ms: number; screen: typeof screens[number]; source: string };
let enabled = false;
try { enabled = localStorage.getItem(preference) === "1"; } catch {}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useMeterEnabled() {
  return useSyncExternalStore(subscribe, () => enabled, () => false);
}

export function toggleMeter() {
  enabled = !enabled;
  try { localStorage.setItem(preference, enabled ? "1" : "0"); } catch {}
  for (const listener of listeners) listener();
}

let frames: SlowFrame[] | undefined;
function recent() {
  if (!frames) {
    try {
      const stored = JSON.parse(localStorage.getItem(history) ?? "[]");
      if (Array.isArray(stored)) frames = stored.filter(row => row && Number.isFinite(row.at) && Number.isFinite(row.ms) && screens.includes(row.screen) && typeof row.source === "string").slice(0, 50);
    } catch {}
  }
  return frames ??= [];
}

export function useSlowFrames() {
  return useSyncExternalStore(subscribe, recent, () => []);
}

interface FrameScript { duration: number; sourceURL: string; sourceCharPosition: number }
interface AnimationFrame extends PerformanceEntry { scripts: FrameScript[]; styleAndLayoutStart: number }

function sourceOf(frame: AnimationFrame) {
  const script = frame.scripts.reduce<FrameScript | undefined>((top, item) => !top || item.duration > top.duration ? item : top, undefined);
  if (!script) return frame.styleAndLayoutStart ? "Layout" : "Browser";
  const url = URL.parse(script.sourceURL, location.href);
  const chunk = url?.origin === location.origin && /^\/assets\/([\w.-]+)\.js$/.exec(url.pathname)?.[1];
  return chunk ? `${chunk.slice(0, 60)}:${script.sourceCharPosition}` : "JavaScript";
}

function Readout() {
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new PerformanceObserver(list => {
      const screen = document.querySelector("[data-settings-sheet]") ? screens[2] : document.querySelector('[data-panel-slot="open"]') ? screens[1] : screens[0];
      const entries = list.getEntries().map(entry => ({ at: Math.round(performance.timeOrigin + entry.startTime), ms: Math.round(entry.duration), screen, source: sourceOf(entry as AnimationFrame) }));
      frames = [...entries.reverse(), ...recent()].slice(0, 50);
      try { localStorage.setItem(history, JSON.stringify(frames)); } catch {}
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
      if (time - start >= 500 && text.current) {
        while (samples[0] && samples[0].time < time - 5000) samples.shift();
        const peak = Math.round(samples.reduce((max, s) => Math.max(max, s.ms), 0));
        text.current.textContent = t("settings.frameMeter.readout", { fps: Math.round(count * 1000 / (time - start)), ms: peak });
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
  }, []);
  return <div ref={text} data-frame-meter="" className="pointer-events-none fixed start-[70px] top-0.5 z-[9999] rounded-md border border-edge bg-panel px-2 text-[11px] leading-[18px] font-medium whitespace-pre text-ink tabular-nums shadow-sm select-none empty:hidden in-[:has([data-window-frame-bar])]:start-[112px]" />;
}

export function FrameMeter() {
  return useMeterEnabled() ? <Readout /> : null;
}
