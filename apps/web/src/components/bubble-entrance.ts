import { PHONE_SEND_FLOW, SEND_FLIGHT_MS, SEND_LANDED_MS, glideOffset, sendEase, sendEaseAcross, sendFlow, sendRowsEase, springTiming } from "@/hooks/use-arrival-flow";
import { morphFrames, type Box } from "./send-morph";
import { cssBezier, pacedSpring } from "@/lib/motion-speed";
import { PHONE_CHAT_MOTION } from "@/lib/phone-chat-motion";
import { phoneApp } from "@/lib/store-app";
import { holdUpdatesFor } from "@/state/send-hold";
import { flyWebFlight, launchWebFlight } from "./web-send-flight";

/** The person's bubble forms out of the composer's field around their words and settles into its place on
 * SEND_MOTION, while the column follows on PHONE_SEND_FLOW from the same press. */
export const SEND_ENTER = PHONE_SEND_FLOW;
/** A bubble taller than this rises whole from under the composer: a ground scaled from one line to many reads as a
 * stretch, not a morph. */
const MORPH_MAX_HEIGHT = 160;
/** On a computer the bubble fades in, grows from 0.9 and rises 16px from its bottom end corner, on the column's follow. */
export const SEND_ENTER_FROM = 0.9;
export const SEND_ENTER_RISE_PX = 16;
/** A reply grows out of its top corner, by the mascot, its words with it. */
const REPLY_SPRING = pacedSpring({ stiffness: 420, damping: 32 });
export const REPLY_GROW = springTiming(REPLY_SPRING.stiffness, REPLY_SPRING.damping);
export const REPLY_GROW_FROM = 0.94;

const STALE_MS = 2_000;
/** Updates arriving while a phone send moves wait this much past its glide: one frame for the commit that starts it. */
const HOLD_PAST_MS = 32;
/** Updates wait for the words to reach their place (the list has glided home by then), not for the spring's last couple of
 * points past it and back. */
export const SEND_HOLD_MS = SEND_LANDED_MS + HOLD_PAST_MS;
/** Where the person's words sat as they sent: the field's text box, its text size and ink, and the composer's bottom. */
type Field = { text: Box; fontSize: number; ink: string; bottom: number };
let launch: { sendId: string; at: number; field: Field | null } | null = null;

/** Read as the send goes, before anything in the page has changed. */
function sentFrom(): Field | null {
  const composer = globalThis.document?.querySelector<HTMLElement>("[data-tour=composer]");
  const field = composer?.querySelector<HTMLTextAreaElement>("textarea");
  const shell = composer?.getBoundingClientRect();
  if (!composer || !field || !shell || shell.height === 0) return null;
  const style = getComputedStyle(field);
  const ink = getComputedStyle(composer).color;
  const box = field.getBoundingClientRect();
  const pad = (side: string) => parseFloat(style.getPropertyValue(`padding-${side}`)) || 0;
  const text = { x: box.left + pad("left"), y: box.top + pad("top"), w: box.width - pad("left") - pad("right"), h: box.height - pad("top") - pad("bottom") };
  return { text, fontSize: parseFloat(style.fontSize) || 16, ink, bottom: shell.bottom };
}

/** A send from this window's composer, noted as it goes, so only its own bubble plays the entrance. */
export function noteSendLaunch(sendId: string): void {
  launch = { sendId, at: Date.now(), field: phoneApp() ? sentFrom() : null };
  // the words are lifted above the composer before its field empties
  if (phoneApp()) {
    const field = document.querySelector<HTMLTextAreaElement>("[data-tour=composer] textarea");
    if (field) launchWebFlight(field);
  }
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (phoneApp() && !reduced) holdUpdatesFor(SEND_HOLD_MS);
}

export function hasSendLaunch(sendId: string | undefined): boolean {
  return Boolean(sendId && launch?.sendId === sendId && Date.now() - launch.at < STALE_MS);
}

/** This send draws no bubble of its own entrance (it carries attachments): its words in flight go. Always null, the
 * entrance it has instead. */
export function dropSendLaunch(sendId: string | undefined): null {
  if (!hasSendLaunch(sendId)) return null;
  launch = null;
  return null;
}

const canAnimate = (el: Element) => typeof (el as HTMLElement).animate === "function";

/** Right to left by the element's own `dir`, read without computing its style: a computed style here restyled the whole
 * transcript for every bubble that arrived. */
function rightToLeft(el: Element): boolean {
  try { return el.matches(":dir(rtl)"); } catch { return el.closest("[dir]")?.getAttribute("dir") === "rtl"; }
}

/** The person's bubble forms out of the composer's field around their words; under reduced motion it fades in where it
 * rests. Transform, ground colour and corners on the bubble, transform and ink on its words: no frame swaps them. */
export function enterFromComposer(bubble: HTMLElement, sendId: string | undefined, reduced: boolean): void {
  if (!hasSendLaunch(sendId) || !canAnimate(bubble)) return;
  const field = launch?.field ?? null;
  launch = null;
  if (!phoneApp()) { riseFromComposer(bubble, reduced); return; }
  if (flyWebFlight(bubble, reduced)) {
    // the words fly from the frame this commit draws, which a slow phone reaches well after the press: what waits on
    // the send waits on that clock, or the working line lands under a bubble still in flight
    if (!reduced) holdUpdatesFor(SEND_HOLD_MS);
    return;
  }
  if (reduced) { bubble.animate([{ opacity: 0 }, { opacity: 1 }], SEND_ENTER); return; }
  if (field) queueMicrotask(() => morphOut(bubble, field));
}

function riseFromComposer(bubble: HTMLElement, reduced: boolean): void {
  bubble.style.transformOrigin = rightToLeft(bubble) ? "0% 100%" : "100% 100%";
  bubble.animate(reduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, transform: `translateY(${SEND_ENTER_RISE_PX}px) scale(${SEND_ENTER_FROM})` }, { opacity: 1, transform: "translateY(0px) scale(1)" }], sendFlow());
}

/** Measured once the commit's layout effects are done, so the column's glide has begun: the frames take that glide out,
 * so the bubble's path on screen is its own. */
function morphOut(bubble: HTMLElement, field: Field): void {
  if (!bubble.isConnected) return;
  const column = bubble.closest<HTMLElement>("[role=log]");
  const glide = column ? glideOffset(column) : 0;
  const rect = bubble.getBoundingClientRect();
  const to = { x: rect.left, y: rect.top - glide, w: rect.width, h: rect.height };
  if (to.w < 1 || to.h < 1) return;
  if (to.h > MORPH_MAX_HEIGHT) { riseFromBelow(bubble, field.bottom - glide, to.y); return; }
  const style = getComputedStyle(bubble);
  const n = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  const kids = [...bubble.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
  const children = kids.map((child) => { const box = child.getBoundingClientRect(); return { x: box.left - rect.left, y: box.top - rect.top }; });
  const textSize = parseFloat(getComputedStyle(kids[0] ?? bubble).fontSize) || field.fontSize;
  const rtl = rightToLeft(bubble);
  const fromLeft = rtl ? to.x : field.text.x - n("padding-left");
  const fromRight = rtl ? field.text.x + field.text.w + n("padding-right") : to.x + to.w;
  const from = { x: fromLeft, y: field.text.y - n("padding-top"), w: fromRight - fromLeft, h: field.text.h + n("padding-top") + n("padding-bottom") };
  const textFrom = rtl ? { x: field.text.x + field.text.w - (to.w - (children[0]?.x ?? 0)), y: field.text.y } : { x: field.text.x, y: field.text.y };
  const frames = morphFrames({
    from, to, textFrom, children,
    textScale: field.fontSize / textSize,
    radii: [n("border-top-left-radius"), n("border-top-right-radius"), n("border-bottom-right-radius"), n("border-bottom-left-radius")],
    ground: { from: "rgba(0, 0, 0, 0)", to: style.backgroundColor },
    ink: { from: field.ink, to: style.color },
    glide,
    glideEase: (t) => sendRowsEase((t * SEND_FLIGHT_MS) / PHONE_SEND_FLOW.duration),
    ease: sendEase,
    easeAcross: sendEaseAcross,
  });
  const timing = { duration: SEND_FLIGHT_MS, easing: "linear" };
  const origins = [bubble, ...kids].map((el) => [el, el.style.transformOrigin] as const);
  for (const [el] of origins) el.style.transformOrigin = "0 0";
  const played = bubble.animate(frames.bubble, timing);
  kids.forEach((child, index) => child.animate(frames.children[index]!, timing));
  const restore = () => { for (const [el, origin] of origins) el.style.transformOrigin = origin; };
  played.addEventListener("finish", restore);
  played.addEventListener("cancel", restore);
}

/** A bubble too tall to morph starts wholly under the composer and rises into its place with the column. */
function riseFromBelow(bubble: HTMLElement, start: number, top: number): void {
  const below = start - top;
  if (below < 0.5) return;
  bubble.animate([{ transform: `translateY(${below}px)` }, { transform: "translateY(0px)" }], SEND_ENTER);
}

/** The reply grows out of its top start corner, the mascot's side, so its top edge moves only with the conversation;
 * its words come with it, so no frame shows an empty bubble where the working line just was. Under reduced motion it
 * only fades. */
export function growFromMascot(bubble: HTMLElement, reduced: boolean): void {
  if (!canAnimate(bubble)) return;
  // on the phone a reply fades in where it rests, on the measured word fade
  if (phoneApp()) {
    const { ms, curve } = PHONE_CHAT_MOTION.words;
    bubble.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: cssBezier(curve) });
    return;
  }
  const rtl = rightToLeft(bubble);
  bubble.style.transformOrigin = rtl ? "100% 0%" : "0% 0%";
  bubble.animate(reduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, transform: `scale(${REPLY_GROW_FROM})` }, { opacity: 1, transform: "scale(1)" }], REPLY_GROW);
}
