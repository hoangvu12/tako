import { SEND_FLIGHT_MS, SEND_MOTION, glideOffset } from "@/hooks/use-arrival-flow";
import { sendFlyer, type FlightTarget } from "@/lib/composer-words";
import { savedHere } from "@/lib/saved";

type Rect = FlightTarget["bubble"];

const OWN_BUBBLE = "[role=log] [data-own-row] > [data-chat-bubble].chat-bubble-user";

const gapKey = () =>
  globalThis.document?.querySelector<HTMLElement>("[data-keyboard]")?.dataset.keyboard === "open" ? "tako.sendRestGapBelow.keyboard" : "tako.sendRestGapBelow";

const restGaps = new Map<string, number>();

function storedGap(): number | null {
  const key = gapKey();
  const known = restGaps.get(key);
  if (known !== undefined) return known;
  try {
    const stored = Number(savedHere()?.getItem(key));
    return Number.isFinite(stored) && stored > 0 ? stored : null;
  } catch {
    return null;
  }
}

const composerBottom = (): number | null => {
  const box = globalThis.document?.querySelector<HTMLElement>("[data-tour=composer]")?.getBoundingClientRect();
  return box && box.height > 0 ? box.bottom : null;
};

export function noteRestingBubble(bubble: Rect): void {
  const bottom = composerBottom();
  if (bottom === null) return;
  const gap = bottom - (bubble.y + bubble.h);
  const key = gapKey();
  if (!(gap > 0) || gap > 600 || gap === restGaps.get(key)) return;
  restGaps.set(key, gap);
  try { savedHere()?.setItem(key, String(Math.round(gap * 10) / 10)); } catch {}
}

/** How far the list holding `log` still has to scroll to show its end. Its own scroller, never the wrapper that clips the
 * column while it glides: that one counts the glide's offset as overflow, and a long send read as a list scrolled up.
 * A list too short to scroll is at its end: what lies around it (the chat's own frame) is never its overflow. */
export function distanceToEnd(log: HTMLElement): number {
  const scroller = log.closest<HTMLElement>(".glass-scroller") ?? scrollContainer(log);
  return scroller ? Math.max(0, scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight) : 0;
}

function scrollContainer(el: HTMLElement): HTMLElement | null {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

function gapFromList(bubble: HTMLElement, bottom: number): number | null {
  const log = bubble.closest<HTMLElement>("[role=log]");
  if (!log || distanceToEnd(log) > 2) return null;
  const last = log.lastElementChild?.getBoundingClientRect();
  const gap = last ? bottom - (last.bottom - glideOffset(log)) : NaN;
  return gap > 0 && gap < 600 ? gap : null;
}

function probeHost(bubble: HTMLElement): HTMLElement | null {
  const chat = bubble.closest<HTMLElement>("[data-mobile-chat]") ?? bubble.closest<HTMLElement>("[role=log]")?.parentElement;
  if (!chat) return null;
  let host = chat.querySelector<HTMLElement>(":scope > [data-flight-probe]");
  if (!host) {
    host = chat.ownerDocument.createElement("div");
    host.dataset.flightProbe = "";
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;contain:layout style";
    chat.append(host);
  }
  return host;
}

function pathTo(root: Element, el: Element): number[] {
  const path: number[] = [];
  for (let at: Element | null = el; at && at !== root; at = at.parentElement) {
    if (!at.parentElement) return [];
    path.unshift([...at.parentElement.children].indexOf(at));
  }
  return path;
}

export function planFlight(text: string, duration: number, reduced: boolean): FlightTarget | null {
  const doc = globalThis.document;
  const bubbles = doc?.querySelectorAll<HTMLElement>(OWN_BUBBLE);
  const last = bubbles?.[bubbles.length - 1];
  const row = last?.parentElement;
  const bottom = composerBottom();
  if (!doc || !last || !row || bottom === null || !text.trim()) return null;
  const gap = storedGap() ?? gapFromList(last, bottom);
  if (gap === null) return null;
  const host = probeHost(last);
  if (!host) return null;
  const frame = last.closest<HTMLElement>("[data-message-row]") ?? row;
  host.style.width = `${frame.getBoundingClientRect().width}px`;
  const probeRow = frame.cloneNode(true) as HTMLElement;
  const probe = pathTo(frame, last).reduce<Element | undefined>((at, index) => at?.children[index], probeRow) as HTMLElement | undefined;
  if (!probe) return null;
  probe.removeAttribute("data-sending");
  probe.style.opacity = "";
  probe.style.transform = "";
  const words = probe.querySelector<HTMLElement>(".chat-text");
  if (words) {
    for (const extra of Array.from(probe.children)) if (!extra.contains(words)) extra.remove();
    words.textContent = text;
  } else probe.textContent = text;
  host.replaceChildren(probeRow);
  const box = probe.getBoundingClientRect();
  const probeStyle = getComputedStyle(probe);
  const n = (name: string) => parseFloat(probeStyle.getPropertyValue(name)) || 0;
  const right = last.getBoundingClientRect().right;
  const bubble = { x: right - box.width, y: bottom - gap - box.height, w: box.width, h: box.height };
  const target: FlightTarget = {
    bubble,
    text: { x: bubble.x + n("padding-left"), y: bubble.y + n("padding-top"), w: box.width - n("padding-left") - n("padding-right"), h: box.height - n("padding-top") - n("padding-bottom") },
    radii: ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"].map(n),
    ground: probeStyle.backgroundColor, ink: probeStyle.color,
    fontSize: parseFloat(probeStyle.fontSize) || 17, lineHeight: parseFloat(probeStyle.lineHeight) || 24,
    duration, spring: SEND_MOTION.rise, across: SEND_MOTION.across, reduced,
  };
  if (box.width > 0 && box.height > 0) noteShape(probe, probeStyle);
  host.replaceChildren();
  return box.width > 0 && box.height > 0 ? target : null;
}

type Shape = { font: string; spacing: number; maxText: number };
let shape: Shape | null = null;
let ruler: CanvasRenderingContext2D | null | undefined;
const WIDTH_STEP = 24;
const SETTLE_MS = 120;

function noteShape(probe: HTMLElement, style: CSSStyleDeclaration): void {
  const pads = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  let maxText = shape?.maxText ?? 0;
  if (!(maxText > 0)) {
    probe.style.width = "100%";
    maxText = probe.getBoundingClientRect().width - pads;
    probe.style.width = "";
  }
  shape = { font: style.font, spacing: parseFloat(style.letterSpacing) || 0, maxText };
}

export function wordsShape(text: string): string | null {
  if (!shape || shape.maxText <= 0) return null;
  if (ruler === undefined) ruler = globalThis.document?.createElement("canvas").getContext("2d") ?? null;
  if (!ruler) return null;
  ruler.font = shape.font;
  const widths = text.split("\n").map((part) => ruler!.measureText(part).width + part.length * shape!.spacing);
  const lines = widths.reduce((sum, width) => sum + Math.max(1, Math.ceil(width / shape!.maxText)), 0);
  return lines > 1 ? `${lines}` : `1:${Math.round(widths[0]! / WIDTH_STEP)}`;
}

let latest = "";
let planned: { text: string; shape: string | null } | null = null;
let waiting: { at: ReturnType<typeof setTimeout>; soon: boolean } | null = null;

function afterFrame(plan: () => void, delay: number): ReturnType<typeof setTimeout> {
  return setTimeout(() => requestAnimationFrame(() => setTimeout(plan, 0)), delay);
}

function planLatest(): void {
  waiting = null;
  const flyer = sendFlyer();
  if (!flyer || planned?.text === latest) return;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  flyer.plan(reduced ? null : planFlight(latest, SEND_FLIGHT_MS, false));
  planned = { text: latest, shape: wordsShape(latest) };
}

export function forgetFlightPlan(): void {
  planned = null;
}

export function planSendFlight(text: string): void {
  if (!sendFlyer() || typeof requestAnimationFrame !== "function") return;
  latest = text;
  const soon = planned === null || wordsShape(text) !== planned.shape;
  if (waiting?.soon) return;
  if (waiting) clearTimeout(waiting.at);
  waiting = { at: afterFrame(planLatest, soon ? 0 : SETTLE_MS), soon };
}
