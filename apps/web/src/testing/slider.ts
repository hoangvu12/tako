import { flushSync } from "react-dom";

const keyOn = (slider: HTMLInputElement, type: "keydown" | "keyup", key: string) =>
  flushSync(() => { slider.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true })); });

export function stepSliderTo(slider: HTMLInputElement, stop: number): void {
  keyOn(slider, "keydown", "Home");
  for (let step = 0; step < stop; step += 1) keyOn(slider, "keydown", "ArrowRight");
}

export function letGoOfSlider(slider: HTMLInputElement): void {
  keyOn(slider, "keyup", "ArrowRight");
}
