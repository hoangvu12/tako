import { forgetFlightPlan, planSendFlight } from "@/components/organisms/chat/flight-plan";
import { setSendFlyer, noteComposerWords, flightLanded } from "@/lib/composer-words";
import { type RefObject, useRef, useCallback, useEffect } from "react";
import type { ThumbCache } from "./strips";
import type { SlidePath } from "../layer-slide";
import type { MobilePlatform } from "../platform";
import { composerHandoff } from "./composer-ack";
import { cssPx } from "./overlays";
import { kbTrace } from "../keyboard";
import { rasterAvatar } from "./avatar";
import type { GlassGlyphs, GlassButtonKind, GlassState } from "./bridge";
import { darkGround, cssHex } from "./colors";
import { covered, transcriptRoom, jumpCovered, round } from "./frames";
import { applyGlassGlyphs } from "./glyphs";
import { buttonKind, readHeader, callHoldsComposer, readComposer, readJump, handoffReason } from "./read-chat";
import { sendClearing, nextTextSeq, typeInto } from "./sent-text";

let glyphsAsked: Promise<GlassGlyphs> | null = null;

const SEND_KINDS: ReadonlySet<string> = new Set(["send", "micSend", "waits"]);

function pressableAt(el: HTMLElement | undefined, kind: GlassButtonKind | undefined): HTMLElement | null {
  if (!el) return null;
  const now = buttonKind(el);
  return !kind || !SEND_KINDS.has(kind) || now === null || now === kind ? el : null;
}

export function sameState(a: GlassState | null, b: GlassState | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function slideStart(now = performance.timeOrigin + performance.now()): number {
  return Math.round(now);
}

const FRESH_FRAMES = 30;
const IDLE_EVERY = 15;
const AVATAR_MS = 1000;
export const REASSERT_MS = 1000;

function inTranscript(node: Node): boolean {
  const el = node instanceof Element ? node : node.parentElement;
  return Boolean(el?.closest("[role=log]"));
}

export function useNativeGlass(platform: MobilePlatform, rootRef: RefObject<HTMLElement | null>, chatOpen: boolean): (path: SlidePath | null) => void {
  const slideRef = useRef<{ until: number; to: number } | null>(null);
  const onSlide = useCallback((path: SlidePath | null) => {
    const glass = platform.glass;
    if (!glass) return;
    if (!path) {
      if (!slideRef.current) return;
      slideRef.current = null;
      glass.slide(null);
      return;
    }
    if (path.duration <= 0) {
      slideRef.current = null;
      glass.slide(path);
      return;
    }
    slideRef.current = { until: performance.now() + path.duration, to: path.points.at(-1) ?? 0 };
    glass.slide(path, slideStart());
  }, [platform]);

  useEffect(() => {
    const glass = platform.glass;
    const root = rootRef.current;
    if (!glass || !root || !chatOpen) return;
    const html = document.documentElement;
    if (glass.glyphs && html.dataset.nativeGlyphs === undefined) {
      glyphsAsked ??= glass.glyphs();
      void glyphsAsked.then((glyphs) => applyGlassGlyphs(html, glyphs), () => {});
    }
    let frame = 0;
    let last: GlassState | null = null;
    let elements: HTMLElement[] = [];
    let field: HTMLTextAreaElement | null = null;
    let fromNative: string | null = null;
    let toNative: string | null = null;
    let nativeEdit = 0;
    let avatar: string | null | undefined;
    let avatarAt = 0;
    let avatarName: string | null = null;
    let nativeFocused = false;
    let sentAt = 0;
    let composerShown = false;
    let flying = false;
    let jumpNative = false;
    const handoff = composerHandoff();
    const sends = sendClearing((flight, took) => glass.answerSend?.(flight, took));
    const thumbCache: ThumbCache = { src: "", data: null };
    const attachmentCache = new Map<string, ThumbCache>();
    const allowReply = glass.reply === true;
    const allowAttachments = glass.attachments === true;
    const liveField = () => (field?.isConnected ? field : shell()?.querySelector("textarea") ?? null);
    let safeBottom = cssPx(root, "var(--m-safe-bottom)");

    const chat = () => root.querySelector<HTMLElement>("[data-mobile-chat]");
    const nav = () => chat()?.querySelector<HTMLElement>("[data-glass-nav]") ?? null;
    const shell = () => chat()?.querySelector<HTMLElement>('[data-tour="composer"]') ?? null;
    const jump = () => chat()?.querySelector<HTMLElement>(".chat-jump:not([data-leaving])") ?? null;

    let fresh = FRESH_FRAMES;
    let count = 0;
    const changed = new MutationObserver((records) => {
      if (records.some((record) => !inTranscript(record.target))) fresh = FRESH_FRAMES;
    });
    changed.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const skinChanged = new MutationObserver(() => { fresh = FRESH_FRAMES; });
    const onVisible = () => {
      if (document.hidden) return;
      fresh = FRESH_FRAMES;
      last = null;
      handoff.recheck();
    };
    skinChanged.observe(html, { attributes: true, attributeFilter: ["data-skin", "class", "style"] });
    const flag = (name: "nativeGlassHeader" | "nativeGlassComposer" | "nativeGlassJump", on: boolean) => {
      if (on && html.dataset[name] === undefined) html.dataset[name] = "";
      else if (!on && html.dataset[name] !== undefined) delete html.dataset[name];
    };

    const emptyNativeAfterSend = () => {
      const took = sends.taken(liveField()?.value ?? "", performance.now());
      if (!took) return;
      kbTrace("send taken", { id: took.id, length: took.text.length });
      fromNative = null;
      toNative = "";
      glass.setText("", took.id, took.edit);
      glass.clearText?.(took.id, took.edit);
    };
    const syncPageText = () => {
      if (field?.isConnected && field.value !== fromNative && field.value !== toNative) {
        toNative = field.value;
        glass.setText(field.value, nextTextSeq(), nativeEdit);
      }
    };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (document.hidden) return;
      count += 1;
      emptyNativeAfterSend();
      syncPageText();
      const now = performance.now();
      const pageMoving = root.querySelector(".mobile-page[data-moving]") !== null;
      const slide = slideRef.current && (now < slideRef.current.until || pageMoving) ? slideRef.current : null;
      if (!slide) slideRef.current = null;
      const dragged = !slide && pageMoving;
      if (fresh > 0) fresh -= 1;
      else if (!dragged && count % IDLE_EVERY !== 0) return;
      const chatEl = chat();
      const navEl = nav();
      const shellEl = shell();
      const page = chatEl?.closest(".mobile-page");
      const left = page ? page.getBoundingClientRect().left - (page.parentElement?.getBoundingClientRect().left ?? 0) : 0;
      const title = navEl?.querySelector("[data-glass=title]");
      const header = chatEl && navEl && title && !covered(title, chatEl) ? readHeader(navEl, left) : null;
      const kb = parseFloat(root.style.getPropertyValue("--m-kb")) || 0;
      const chatPad = chatEl ? parseFloat(getComputedStyle(chatEl).paddingBottom) : NaN;
      const baseline = window.innerHeight - (Number.isFinite(chatPad) ? chatPad : Math.max(safeBottom, kb));
      const calling = callHoldsComposer(chatEl);
      const read = chatEl && shellEl && !calling && !covered(shellEl, chatEl) ? readComposer(shellEl, baseline, left, transcriptRoom(chatEl), allowReply, allowAttachments, thumbCache, attachmentCache) : null;
      const jumpEl = glass.jump ? jump() : null;
      const jumpHidden = Boolean(chatEl && jumpEl && jumpCovered(jumpEl, chatEl));
      const nativeJump = chatEl && jumpEl && !jumpHidden ? readJump(jumpEl, baseline, left) : null;
      handoff.want(Boolean(read));
      const nativeComposer = read && (!glass.acks || handoff.native()) ? read.composer : null;
      if ((glass.acks && handoff.pending()) || read?.pending) fresh = Math.max(fresh, 1);
      elements = read?.elements ?? [];
      field = read?.field ?? null;
      const styles = getComputedStyle(root);
      const next: GlassState = {
        dark: darkGround(cssHex(styles.getPropertyValue("--color-app"))) ?? (html.dataset.skin === "grok-dark" || root.dataset.scheme === "dark"),
        offset: slide ? slide.to : header || read || nativeJump ? round(left) : last?.offset ?? round(left),
        accent: styles.getPropertyValue("--color-accent").trim(),
        ground: cssHex(styles.getPropertyValue("--color-app")) ?? "",
        header,
        composer: nativeComposer && glass.answerSend ? { ...nativeComposer, answersSends: true } : nativeComposer,
        handoff: Boolean(chatEl) && (!header || !nativeComposer),
        ...(glass.jump ? { jump: nativeJump, ...(jumpHidden ? { jumpHandoff: true } : {}) } : {}),
        ...(calling ? { call: true } : {}),
        ...(html.dataset.split !== undefined ? { split: true } : {}),
      };
      const renamed = Boolean(header) && header!.name !== avatarName;
      const avatarDue = renamed || avatar === undefined || (avatar === null ? now - avatarAt > 100 : !slide && !dragged && now - avatarAt > AVATAR_MS);
      if (header && avatarDue) {
        avatarAt = now;
        avatarName = header.name;
        const drawn = rasterAvatar(navEl!.querySelector("[data-glass-avatar]"));
        if (drawn !== avatar) { avatar = drawn; glass.setAvatar(drawn); }
      }
      flag("nativeGlassHeader", Boolean(header));
      const nativeOwns = glass.acks ? handoff.pageHidden() : Boolean(next.composer);
      flag("nativeGlassComposer", nativeOwns);
      const flies = Boolean(nativeOwns && glass.flight && glass.endFlight && glass.shiftFlight && glass.planFlight && glass.dropFlight);
      if (flies !== flying) {
        flying = flies;
        setSendFlyer(flies ? { fly: glass.flight!, shift: glass.shiftFlight!, end: glass.endFlight!, plan: glass.planFlight!, drop: glass.dropFlight! } : null);
      }
      jumpNative = Boolean(nativeJump) || (jumpNative && Boolean(chatEl?.querySelector(".chat-jump[data-leaving]")));
      flag("nativeGlassJump", jumpNative);
      if (nativeOwns !== composerShown) {
        composerShown = nativeOwns;
        kbTrace(composerShown ? "native composer" : "page composer", { why: composerShown ? "shown" : handoff.refusal() ?? (chatEl ? handoffReason(shellEl, chatEl, allowReply, allowAttachments) : "chat closed") });
        if (composerShown && field && document.activeElement === field) glass.focus();
      }
      if (!sameState(last, next) || (!slide && !dragged && now - sentAt > REASSERT_MS)) {
        last = next;
        sentAt = now;
        glass.update(next);
      }
      syncPageText();
    };

    const click = (el: Element | null | undefined) => (el instanceof HTMLElement ? el : null)?.click();
    const stop = glass.onEvent((event) => {
      switch (event.type) {
        case "tap": {
          if (event.target === "plus") click(shell()?.querySelector("[data-composer-plus]")?.closest("button") ?? shell()?.querySelector("[data-composer-plus]"));
          else if (event.target === "clearReply") click(shell()?.querySelector("[data-composer-reply] button"));
          else if (event.target === "jump") click(jump());
          else click(nav()?.querySelector(`[data-glass=${event.target}]`));
          break;
        }
        case "attachment": {
          const item = shell()?.querySelector(`[data-composer-attachment][data-attachment-id="${CSS.escape(event.id)}"]`);
          click(item?.querySelector(`[data-attachment-action="${event.action}"]`));
          break;
        }
        case "button": {
          if (event.kind === "send" || event.kind === "micSend") {
            kbTrace("send tap", { kind: event.kind, keyboard: root.dataset.keyboard ?? "down" });
            sends.tapped(liveField()?.value ?? "", performance.now(), nativeEdit, event.flight);
            forgetFlightPlan();
          }
          const press = (): boolean => {
            const target = (event.kind && (elements.find((el) => el.isConnected && buttonKind(el) === event.kind)
              ?? [...shell()?.querySelectorAll<HTMLElement>("button") ?? []].find((el) => buttonKind(el) === event.kind)))
              || pressableAt(elements[event.index], event.kind);
            if (!target) return false;
            if (event.alternate) target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true }));
            else click(target);
            return true;
          };
          if (press()) { if (SEND_KINDS.has(event.kind ?? "")) queueMicrotask(emptyNativeAfterSend); }
          else if (SEND_KINDS.has(event.kind ?? "")) requestAnimationFrame(() => { if (press()) queueMicrotask(emptyNativeAfterSend); else sends.refused(); });
          break;
        }
        case "text": {
          if (event.edit !== undefined) {
            if (event.edit <= nativeEdit) break;
            nativeEdit = event.edit;
          }
          const echo = event.edit === undefined && sends.echo(event.text, performance.now());
          if (echo) {
            kbTrace("stale text dropped", { taken: echo.taken ? 1 : 0, length: event.text.length });
            if (echo.taken) {
              glass.setText("", nextTextSeq(), nativeEdit);
              glass.clearText?.(nextTextSeq(), nativeEdit);
            }
            break;
          }
          fromNative = event.text;
          toNative = null;
          const target = liveField();
          if (target) typeInto(target, event.text);
          break;
        }
        case "cleared":
          sends.cleared(event.id);
          kbTrace("native cleared", { id: event.id });
          break;
        case "submit": {
          const target = liveField();
          sends.tapped(target?.value ?? "", performance.now(), nativeEdit, event.flight);
          forgetFlightPlan();
          const sendButton = elements.find((el) => buttonKind(el) === "send" || buttonKind(el) === "micSend");
          if (sendButton) click(sendButton);
          else target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
          queueMicrotask(emptyNativeAfterSend);
          break;
        }
        case "focus": {
          nativeFocused = event.focused;
          if (event.focused) root.dataset.glassFocused = ""; else delete root.dataset.glassFocused;
          break;
        }
        case "height": shell()?.style.setProperty("--glass-composer-h", `${event.height}px`); break;
        case "words": noteComposerWords(event.words); planSendFlight(fromNative ?? ""); break;
        case "flight": flightLanded(event.id); break;
        case "composer": {
          if (event.text) noteComposerWords(event.text);
          handoff.ack(event);
          fresh = FRESH_FRAMES;
          kbTrace("composer ack", { shown: event.shown ? 1 : 0, reason: event.reason ?? "" });
          break;
        }
      }
    });

    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLTextAreaElement) || html.dataset.nativeGlassComposer === undefined || !shell()?.contains(target)) return;
      target.blur();
      glass.focus();
    };
    const onResize = () => { safeBottom = cssPx(root, "var(--m-safe-bottom)"); fresh = FRESH_FRAMES; };
    document.addEventListener("focus", onFocus, true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("resize", onResize);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      changed.disconnect();
      skinChanged.disconnect();
      stop();
      document.removeEventListener("focus", onFocus, true);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("resize", onResize);
      if (nativeFocused) glass.blur();
      delete root.dataset.glassFocused;
      delete html.dataset.nativeGlassHeader;
      delete html.dataset.nativeGlassComposer;
      delete html.dataset.nativeGlassJump;
      slideRef.current = null;
      glass.clear();
    };
  }, [platform, rootRef, chatOpen]);

  return onSlide;
}
