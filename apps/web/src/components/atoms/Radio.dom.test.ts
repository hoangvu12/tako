// @vitest-environment happy-dom
import { createElement } from "react";
import { expect, it, vi } from "vite-plus/test";
import { mounted } from "@/testing/mounted";
import { Radio, RadioGroup } from "./Radio";

const answers = (chooses: "on-arrow" | "on-press", choose: (value: string) => void) => createElement(
  RadioGroup<string>,
  { label: "Which size?", value: "small", onValueChange: choose, chooses, children: ["small", "large"].map((size) => createElement(Radio, { key: size, value: size, "aria-label": size })) },
);

it("moves with the arrow keys without choosing where a choice is sent at once", async () => {
  const choose = vi.fn();
  const page = await mounted(answers("on-press", choose));
  const [small, large] = [page.find('[aria-label="small"]'), page.find('[aria-label="large"]')];
  small.focus();
  await page.type(small, "ArrowDown");
  expect(document.activeElement).toBe(large);
  expect(choose).not.toHaveBeenCalled();
  await page.press(large);
  expect(choose.mock.calls).toEqual([["large"]]);
});

it("chooses with the arrow keys elsewhere", async () => {
  const choose = vi.fn();
  const page = await mounted(answers("on-arrow", choose));
  const small = page.find('[aria-label="small"]');
  small.focus();
  await page.type(small, "ArrowDown");
  expect(choose.mock.calls).toEqual([["large"]]);
});
