import type { ScreenInput } from "../../../../../packages/shared/screens";

type Position = [x: number, y: number];
type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

/** Where a point is on the watched screen, 0 to 1 each way. Beside the picture it is null, or the nearest edge with `held`. */
export function pictureAt(box: Box, picture: { width: number; height: number }, point: { x: number; y: number }, held = false): Position | null {
  if (!picture.width || !picture.height) return null;
  const scale = Math.min(box.width / picture.width, box.height / picture.height);
  const width = picture.width * scale, height = picture.height * scale;
  const x = (point.x - box.left - (box.width - width) / 2) / width;
  const y = (point.y - box.top - (box.height - height) / 2) / height;
  if (held) return [Math.min(Math.max(x, 0), 1), Math.min(Math.max(y, 0), 1)];
  return x < 0 || y < 0 || x >= 1 || y >= 1 ? null : [x, y];
}

const WHEEL_PER_PIXEL = 1.2;
const PIXELS_PER_LINE = 40;
const MODIFIER_KEYS: Record<string, number> = { ShiftLeft: 160, ShiftRight: 161, ControlLeft: 162, ControlRight: 163, AltLeft: 164, AltRight: 165 };
const STAY_HERE = new Set(["Meta", "CapsLock", "NumLock", "ScrollLock", "AltGraph", "Dead", "Process", "Unidentified"]);
export const ALT = 164, TAB = 9, WINDOWS = 91;

const keyCode = (event: KeyboardEvent) => MODIFIER_KEYS[event.code] ?? event.keyCode;
const typesText = (event: KeyboardEvent) => event.key.length === 1 && (event.getModifierState("AltGraph") || !(event.ctrlKey || event.altKey));

/** Sends what the person does over `picture` and types into `typing`, a text field that is empty between characters, so a
 * keyboard program on this computer writes into it as into any other field. Returns the way to stop. */
export function sendInput({ picture, typing, send }: { picture: HTMLVideoElement; typing: HTMLTextAreaElement; send: (input: ScreenInput) => void }): () => void {
  const stopping = new AbortController();
  const { signal } = stopping;
  const heldKeys = new Set<number>();
  const heldButtons = new Set<number>();
  let waitingAlt: number | null = null;
  let wheel: Position = [0, 0];

  const at = (event: MouseEvent) => pictureAt(picture.getBoundingClientRect(), { width: picture.videoWidth, height: picture.videoHeight }, { x: event.clientX, y: event.clientY }, heldButtons.size > 0);
  const press = (key: number, down: boolean) => {
    if (down) heldKeys.add(key);
    else if (!heldKeys.delete(key)) return;
    send({ key, down });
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
    const point = at(event);
    if (!point) return;
    event.preventDefault();
    typing.focus({ preventScroll: true });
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

  const typed = () => {
    const text = typing.value;
    typing.value = "";
    if (text) send({ text });
  };
  typing.addEventListener("input", (event) => { if (!(event as InputEvent).isComposing) typed(); }, { signal });
  typing.addEventListener("compositionend", typed, { signal });

  // On window, and first: this app's own shortcuts must not hear what is meant for the other computer.
  window.addEventListener("keydown", (event) => {
    if (event.target !== typing) return;
    event.stopImmediatePropagation();
    if (event.isComposing || STAY_HERE.has(event.key) || typesText(event)) return;
    event.preventDefault();
    const key = keyCode(event);
    if (event.key === "Alt") {
      if (!heldKeys.has(key)) waitingAlt = key;
      return;
    }
    pressWaitingAlt();
    press(key, true);
  }, { signal, capture: true });
  window.addEventListener("keyup", (event) => {
    if (event.target !== typing) return;
    event.stopImmediatePropagation();
    if (event.key === "Alt") {
      event.preventDefault();
      pressWaitingAlt();
    }
    press(keyCode(event), false);
  }, { signal, capture: true });

  typing.focus({ preventScroll: true });
  return () => stopping.abort();
}
