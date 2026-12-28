// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { watchKeysForElsewhere } from "@/lib/keys-elsewhere";
import type { ScreenInput } from "../../../../../../packages/shared/screens";
import { nearestInPicture, pictureAt, sendInput } from "./remote-input";

let picture: HTMLVideoElement;
let typingField: HTMLTextAreaElement;
let sent: ScreenInput[];
let stop: () => void;

beforeAll(watchKeysForElsewhere);
beforeEach(() => {
  picture = document.body.appendChild(document.createElement("video"));
  typingField = document.body.appendChild(document.createElement("textarea"));
  Object.defineProperties(picture, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
  picture.getBoundingClientRect = () => new DOMRect(100, 50, 960, 540);
  sent = [];
  stop = sendInput({ picture, typingField, send: (input) => sent.push(input) });
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

const key = (type: "keydown" | "keyup", init: KeyboardEventInit) => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  typingField.dispatchEvent(event);
  return event;
};
const writes = (text: string) => {
  typingField.value += text;
  typingField.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
};
const mouse = (target: EventTarget, type: string, x: number, y: number, button = 0) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button }));

// happy-dom's WheelEvent has no position.
const wheel = (deltaY: number) => Object.defineProperties(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY }), { clientX: { value: 580 }, clientY: { value: 320 } });

describe("typing on another device", () => {
  it("sends what a Vietnamese keyboard program writes, its corrections in between", () => {
    key("keydown", { key: "a", keyCode: 65 });
    writes("a");
    key("keydown", { key: "Backspace", keyCode: 8 });
    key("keyup", { key: "Backspace", keyCode: 8 });
    writes("â");

    expect(sent).toEqual([{ text: "a" }, { key: 8, down: true }, { key: 8, down: false }, { text: "â" }]);
  });

  it("sends composed text once, when it is finished", () => {
    typingField.value = "việ";
    typingField.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
    expect(sent).toEqual([]);
    typingField.value = "việt";
    typingField.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "việt" }));
    typingField.dispatchEvent(new InputEvent("input", { bubbles: true }));

    expect(sent).toEqual([{ text: "việt" }]);
  });

  it("sends a shortcut as keys and keeps it from this app", () => {
    let heard = 0;
    const listener = () => { heard += 1; };
    document.addEventListener("keydown", listener);
    key("keydown", { key: "Control", code: "ControlRight", keyCode: 17, ctrlKey: true });
    const letter = key("keydown", { key: "c", keyCode: 67, ctrlKey: true });
    key("keyup", { key: "c", keyCode: 67, ctrlKey: true });
    key("keyup", { key: "Control", code: "ControlRight", keyCode: 17 });
    document.removeEventListener("keydown", listener);

    expect(sent).toEqual([{ key: 163, down: true }, { key: 67, down: true }, { key: 67, down: false }, { key: 163, down: false }]);
    expect(letter.defaultPrevented).toBe(true);
    expect(heard).toBe(0);
  });

  it("holds Alt back until another key joins it, so Alt+Tab here presses nothing there", () => {
    key("keydown", { key: "Alt", code: "AltLeft", keyCode: 18, altKey: true });
    key("keydown", { key: "Meta", keyCode: 91, metaKey: true });
    expect(sent).toEqual([]);

    key("keydown", { key: "F4", keyCode: 115, altKey: true });
    expect(sent).toEqual([{ key: 164, down: true }, { key: 115, down: true }]);
  });
});

describe("letting go", () => {
  const holdShiftAndDrag = () => {
    key("keydown", { key: "Shift", code: "ShiftLeft", keyCode: 16, shiftKey: true });
    mouse(picture, "mousedown", 580, 320);
    sent.length = 0;
  };
  const released = [{ button: 0, down: false, at: [0.5, 0.5] }, { key: 160, down: false }];

  it("releases what is held when the typing field loses the focus, though the picture goes on", () => {
    holdShiftAndDrag();
    document.body.appendChild(document.createElement("button")).focus();
    expect(sent).toEqual(released);
  });

  it("releases what is held when sending stops", () => {
    holdShiftAndDrag();
    stop();
    expect(sent).toEqual(released);
  });

  it("keeps to itself what is typed here after sending stopped, also once sending starts again", () => {
    stop();
    expect(document.activeElement).not.toBe(typingField);
    writes("secret");
    stop = sendInput({ picture, typingField, send: (input) => sent.push(input) });
    writes("a");
    expect(sent).toEqual([{ text: "a" }]);
  });

  it("ends a drag the system took the pointer from", () => {
    holdShiftAndDrag();
    picture.dispatchEvent(new Event("lostpointercapture"));
    expect(sent).toEqual([released[0]]);
  });
});

describe("pointing on another device", () => {
  it("places a click by the picture and leaves the bars beside it alone", () => {
    const wide = new DOMRect(0, 0, 1000, 450);
    expect(pictureAt(wide, { width: 1920, height: 1080 }, { x: 500, y: 225 })).toEqual([0.5, 0.5]);
    expect(pictureAt(wide, { width: 1920, height: 1080 }, { x: 50, y: 225 })).toBeNull();
    expect(nearestInPicture(wide, { width: 1920, height: 1080 }, { x: 50, y: 225 })).toEqual([0, 0.5]);
  });

  it("releases a drag that ends outside the picture at its edge", () => {
    mouse(picture, "mousedown", 580, 320);
    mouse(window, "mouseup", 5_000, 320);

    expect(sent).toEqual([{ button: 0, down: true, at: [0.5, 0.5] }, { button: 0, down: false, at: [1, 0.5] }]);
  });

  it("adds up small wheel steps instead of dropping them", () => {
    for (let step = 0; step < 11; step += 1) picture.dispatchEvent(wheel(0.5));

    expect(sent.reduce((total, input) => total + ("wheel" in input ? input.wheel[1] : 0), 0)).toBe(-6);
  });
});
