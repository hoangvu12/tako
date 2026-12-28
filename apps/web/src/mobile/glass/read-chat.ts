import { appliedTextScale } from "../text-scale";
import { type ThumbCache, hasStrips, readReply, readAttachments } from "./strips";
import type { GlassButtonKind, GlassButton, GlassHeader, GlassJump, GlassFrame, GlassComposer } from "./bridge";
import { restingColors } from "./colors";
import { restingFrame, round, translateY, keyboardRide, covered } from "./frames";

export function callHoldsComposer(chat: Element | null): boolean {
  return Boolean(chat?.querySelector("[data-call-surface]:not([data-call-leaving])"));
}

export function buttonKind(el: HTMLElement): GlassButtonKind | null {
  if (el.matches("[data-composer-stop]")) return "stop";
  if (el.matches('[data-voice-mic="start"]')) return "mic";
  if (el.matches('[data-voice-mic="send"]')) return "micSend";
  if (el.matches('[data-voice-mic="done"]')) return "keep";
  if (el.matches("[data-composer-send]")) return el.dataset.composerSend === "waits" ? "waits" : "send";
  if (el.closest("[data-composer-follow-up]") && el.getAttribute("aria-haspopup")) return "followUp";
  if (el.matches('[data-call-button="composer"]')) return el.hasAttribute("data-call-active") ? "hangUp" : "call";
  return null;
}

export function composerButtons(actions: Element | null): { buttons: GlassButton[]; elements: HTMLElement[] } | null {
  const elements = actions ? [...actions.querySelectorAll<HTMLElement>("button")].sort((a, b) => a.offsetLeft - b.offsetLeft) : [];
  const buttons: GlassButton[] = [];
  for (const el of elements) {
    const kind = buttonKind(el);
    if (!kind) return null;
    const { fill, ink } = restingColors(el);
    buttons.push({ kind, disabled: (el as HTMLButtonElement).disabled, label: el.getAttribute("aria-label") ?? "", fill, ink });
  }
  return { buttons, elements };
}

export function readHeader(nav: Element, dx: number): GlassHeader | null {
  const back = nav.querySelector("[data-glass=back]");
  const title = nav.querySelector("[data-glass=title]");
  const right = nav.querySelector<HTMLElement>("[data-glass=right]");
  if (!title) return null;
  return {
    back: back ? restingFrame(back, dx) : null,
    title: restingFrame(title, dx),
    right: right ? restingFrame(right, dx) : null,
    name: title.querySelector("[data-glass-name]")?.textContent ?? "",
    live: Boolean(right?.querySelector("[data-glass-live]")),
    backLabel: back?.getAttribute("aria-label") ?? "",
    titleLabel: title.getAttribute("aria-label") ?? "",
    rightLabel: right?.getAttribute("aria-label") ?? "",
  };
}

export function readJump(el: HTMLElement, baseline: number, dx: number): GlassJump {
  const raw = restingFrame(el, dx);
  const frame: GlassFrame = { ...raw, y: round(raw.y - translateY(el)) };
  return {
    frame,
    gap: Math.round(baseline - (frame.y + frame.h - keyboardRide(el))),
    label: el.getAttribute("aria-label") ?? "",
  };
}

export function readComposer(
  shell: HTMLElement,
  baseline: number,
  dx: number,
  room: number,
  allowReply: boolean,
  allowAttachments: boolean,
  thumbCache: ThumbCache,
  attachmentCache: Map<string, ThumbCache>,
): { composer: GlassComposer; elements: HTMLElement[]; field: HTMLTextAreaElement | null; pending: boolean } | null {
  if (hasStrips(shell, allowReply, allowAttachments)) return null;
  const field = shell.querySelector<HTMLTextAreaElement>("textarea");
  const actions = composerButtons(shell.querySelector("[data-composer-actions]"));
  if (!actions) return null;
  if (!field) return null;
  const frame = restingFrame(shell, dx);
  const plus = shell.querySelector("[data-composer-plus]");
  const reply = allowReply ? readReply(shell, thumbCache) : null;
  const attachments = allowAttachments ? readAttachments(shell, attachmentCache) : null;
  return {
    composer: {
      frame,
      gap: Math.round(baseline - (frame.y + frame.h - keyboardRide(shell))),
      plus: Boolean(plus),
      plusLabel: plus?.closest("button")?.getAttribute("aria-label") ?? plus?.getAttribute("aria-label") ?? "",
      placeholder: field.placeholder,
      disabled: field.disabled,
      voice: null,
      ...(reply ? { reply: reply.reply } : {}),
      ...(attachments ? { attachments: attachments.attachments } : {}),
      buttons: actions.buttons,
      returnSends: field.getAttribute("enterkeyhint") === "send",
      fontScale: appliedTextScale(),
      room,
    },
    elements: actions.elements,
    field,
    pending: Boolean(reply?.pending || attachments?.pending),
  };
}

export function handoffReason(shell: HTMLElement | null, chat: HTMLElement, allowReply: boolean, allowAttachments: boolean): string {
  if (callHoldsComposer(chat)) return "call";
  if (!shell) return "no composer";
  if (covered(shell, chat)) return "covered";
  if (hasStrips(shell, allowReply, allowAttachments)) return "strip";
  if (!composerButtons(shell.querySelector("[data-composer-actions]"))) return "button without a twin";
  return "no field";
}
