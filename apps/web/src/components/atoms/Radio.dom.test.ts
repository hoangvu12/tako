// @vitest-environment happy-dom
import { createElement } from "react";
import { expect, it, vi } from "vite-plus/test";
import { mounted } from "@/testing/mounted";
import { Radio, RadioGroup, RadioRow } from "./Radio";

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

it("chooses the focused one with Enter and never sends the form it stands in", async () => {
  const [choose, send] = [vi.fn(), vi.fn((event: Event) => event.preventDefault())];
  const page = await mounted(createElement("form", { onSubmit: send as never }, answers("on-press", choose), createElement("button", { type: "submit" })));
  const small = page.find('[aria-label="small"]');
  small.focus();
  await page.type(small, "ArrowDown");
  await page.type(page.find('[aria-label="large"]'), "Enter");
  expect(choose.mock.calls).toEqual([["large"]]);
  expect(send).not.toHaveBeenCalled();
});

it("goes to the last and the first one with End and Home", async () => {
  const choose = vi.fn();
  const page = await mounted(answers("on-arrow", choose));
  const [small, large] = [page.find('[aria-label="small"]'), page.find('[aria-label="large"]')];
  small.focus();
  await page.type(small, "End");
  expect(document.activeElement).toBe(large);
  expect(choose.mock.calls).toEqual([["large"]]);
  await page.type(large, "Home");
  expect(document.activeElement).toBe(small);
});

it("does nothing at a press on a row while its group is off", async () => {
  const open = vi.fn();
  const row = createElement(RadioRow, { value: "pick", onClick: open, children: "Pick a folder" });
  const group = (disabled: boolean) => createElement(RadioGroup<string>, { label: "Folder", value: "own", onValueChange: () => undefined, chooses: "on-press", disabled, children: row });
  const page = await mounted(group(true));
  await page.press(page.find("[role=radio]"));
  expect(open).not.toHaveBeenCalled();
  await page.show(group(false));
  await page.press(page.find("[role=radio]"));
  expect(open).toHaveBeenCalledTimes(1);
});
