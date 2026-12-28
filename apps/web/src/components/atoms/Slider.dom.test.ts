// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { letGoOfSlider, stepSliderTo } from "@/testing/slider";
import { mounted } from "@/testing/mounted";
import { typeInto } from "@/testing/type-into";
import { Slider } from "./Slider";

const released = vi.fn<(value: number) => void>();
function Volume() {
  const [value, setValue] = useState(0);
  return createElement(Slider, { label: "Volume", max: 5, value, onValueChange: setValue, onRelease: released, valueText: String });
}

it("tells its owner a value once it is let go, not on every step", async () => {
  released.mockClear();
  const page = await mounted(createElement(Volume));
  const slider = page.find<HTMLInputElement>("[type=range]");
  await act(async () => stepSliderTo(slider, 3));
  expect(slider.value).toBe("3");
  expect(released).not.toHaveBeenCalled();
  await act(async () => letGoOfSlider(slider));
  expect(released.mock.calls).toEqual([[3]]);
});

it("keeps a value that a phone's screen reader set, which presses no key and drags nothing", async () => {
  released.mockClear();
  const page = await mounted(createElement(Volume));
  const slider = page.find<HTMLInputElement>("[type=range]");
  await act(async () => typeInto(slider, "4"));
  expect(slider.value).toBe("4");
  expect(released.mock.calls).toEqual([[4]]);
});
