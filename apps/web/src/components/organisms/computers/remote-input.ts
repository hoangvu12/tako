import { captureKeys } from "@/lib/keys-elsewhere";
import type { ScreenInput } from "../../../../../../packages/shared/screens";

type Position = [x: number, y: number];
type StopSending = () => void;
type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

const inPicture = (box: Box, picture: { width: number; height: number }, point: { x: number; y: number }): Position => {
  const scale = Math.min(box.width / picture.width, box.height / picture.height);
  const width = picture.width * scale, height = picture.height * scale;
  return [(point.x - box.left - (box.width - width) / 2) / width, (point.y - box.top - (box.height - height) / 2) / height];
};

export function pictureAt(...where: Parameters<typeof inPicture>): Position | null {
  const [x, y] = inPicture(...where);
  return x >= 0 && y >= 0 && x < 1 && y < 1 ? [x, y] : null;
}

export function nearestInPicture(...where: Parameters<typeof inPicture>): Position | null {
  const [x, y] = inPicture(...where);
  return Number.isFinite(x) && Number.isFinite(y) ? [Math.min(Math.max(x, 0), 1), Math.min(Math.max(y, 0), 1)] : null;
}

const WHEEL_PER_PIXEL = 1.2;
const PIXELS_PER_LINE = 40;
const MODIFIER_KEYS: Record<string, number> = { ShiftLeft: 160, ShiftRight: 161, ControlLeft: 162, ControlRight: 163, AltLeft: 164, AltRight: 165 };
const STAY_HERE = new Set(["Meta", "CapsLock", "NumLock", "ScrollLock", "AltGraph", "Dead", "Process", "Unidentified"]);
export const ALT = 164, TAB = 9, WINDOWS = 91;

const keyCode = (event: KeyboardEvent) => MODIFIER_KEYS[event.code] ?? event.keyCode;
const typesText = (event: KeyboardEvent) => event.key.length === 1 && (event.getModifierState("AltGraph") || !(event.ctrlKey || event.altKey));

export function sendInput({ picture, typingField, send }: { picture: HTMLVideoElement; typingField: HTMLTextAreaElement; send: (input: ScreenInput) => void }): StopSending {
  const stopping = new AbortController();
  const { signal } = stopping;
  const heldKeys = new Set<number>();
  const heldButtons = new Set<number>();
  let waitingAlt: number | null = null;
  let wheel: Position = [0, 0];
  let lastAt: Position = [0.5, 0.5];

  const at = (event: MouseEvent) => {
    const point = (heldButtons.size > 0 ? nearestInPicture : pictureAt)(picture.getBoundingClientRect(), { width: picture.videoWidth, height: picture.videoHeight }, { x: event.clientX, y: event.clientY });
    if (point) lastAt = point;
    return point;
  };
  const releaseButtons = () => {
    for (const button of heldButtons) send({ button, down: false, at: lastAt });
    heldButtons.clear();
  };
  const press = (key: number, down: boolean) => {
    if (down) heldKeys.add(key);
    else if (!heldKeys.delete(key)) return;
    send({ key, down });
  };
  const releaseEverything = () => {
    releaseButtons();
    for (const key of heldKeys) press(key, false);
    waitingAlt = null;
  };
  const pressWaitingAlt = () => {
    if (waitingAlt === null) return;
    press(waitingAlt, true);
    waitingAlt = null;
  };

  picture.addEventListener("pointermove", (event) => {
    const move = at(event);
    if (move) send({ move });
  }, { signal });
  picture.addEventListener("pointerdown", (event) => {
    if (!at(event)) return;
    typingField.focus({ preventScroll: true });
    picture.setPointerCapture(event.pointerId);
  }, { signal });
  // A second button pressed during a drag fires no pointerdown, only mousedown.
  picture.addEventListener("mousedown", (event) => {
    const point = at(event);
    if (!point) return;
    event.preventDefault();
    pressWaitingAlt();
    heldButtons.add(event.button);
    send({ button: event.button, down: true, at: point });
  }, { signal });
  window.addEventListener("mouseup", (event) => {
    if (!heldButtons.has(event.button)) return;
    const point = at(event)!;
    heldButtons.delete(event.button);
    send({ button: event.button, down: false, at: point });
  }, { signal, capture: true });
  picture.addEventListener("lostpointercapture", releaseButtons, { signal });
  picture.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
  picture.addEventListener("wheel", (event) => {
    event.preventDefault();
    if (!at(event)) return;
    pressWaitingAlt();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? WHEEL_PER_PIXEL : WHEEL_PER_PIXEL * PIXELS_PER_LINE;
    const wanted: Position = [wheel[0] + event.deltaX * unit, wheel[1] - event.deltaY * unit];
    const whole: Position = [Math.trunc(wanted[0]), Math.trunc(wanted[1])];
    wheel = [wanted[0] - whole[0], wanted[1] - whole[1]];
    if (whole[0] || whole[1]) send({ wheel: whole });
  }, { signal, passive: false });

  typingField.addEventListener("blur", releaseEverything, { signal });
  const typed = () => {
    const text = typingField.value;
    typingField.value = "";
    if (text) send({ text });
  };
  typingField.addEventListener("input", (event) => { if (!(event as InputEvent).isComposing) typed(); }, { signal });
  typingField.addEventListener("compositionend", typed, { signal });

  const keyDown = (event: KeyboardEvent) => {
    if (event.isComposing || STAY_HERE.has(event.key) || typesText(event)) return;
    event.preventDefault();
    const key = keyCode(event);
    if (event.key === "Alt") {
      if (!heldKeys.has(key)) waitingAlt = key;
      return;
    }
    pressWaitingAlt();
    press(key, true);
  };
  const keyUp = (event: KeyboardEvent) => {
    if (event.key === "Alt") {
      event.preventDefault();
      pressWaitingAlt();
    }
    press(keyCode(event), false);
  };
  signal.addEventListener("abort", captureKeys(typingField, (event) => (event.type === "keydown" ? keyDown : keyUp)(event)));

  typingField.value = "";
  typingField.focus({ preventScroll: true });
  return () => {
    releaseEverything();
    stopping.abort();
    typingField.value = "";
    typingField.blur();
  };
}
