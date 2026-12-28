// @vitest-environment happy-dom
import { act, createElement } from "react";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import type { EffortLevel } from "../../../../../../packages/shared/wire";
import { setLocale } from "@/lib/i18n";
import { letGoOfSlider, stepSliderTo } from "@/testing/slider";
import { mounted } from "@/testing/mounted";
import { PickerThinkingPart } from "./PickerThinking";

beforeEach(() => setLocale("en"));

const picker = (current: EffortLevel, onPick: (level: EffortLevel | undefined) => void) =>
  createElement(PickerThinkingPart, { thinking: { kind: "levels", levels: ["low", "medium", "high"], current, onPick } });

it("follows a level saved elsewhere after the slider was moved away and back", async () => {
  const pick = vi.fn();
  const page = await mounted(picker("medium", pick));
  const slider = page.find<HTMLInputElement>("[type=range]");
  await act(async () => stepSliderTo(slider, 3));
  expect(slider.value).toBe("3");
  await act(async () => stepSliderTo(slider, 2));
  await act(async () => letGoOfSlider(slider));
  expect(pick).not.toHaveBeenCalled();
  await page.show(picker("high", pick));
  expect(slider.value).toBe("3");
  expect(page.find("[data-picker-thinking-name]").textContent).toBe("High");
});
