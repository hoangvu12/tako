// @vitest-environment happy-dom
import { act, createElement } from "react";
import { expect, it, vi } from "vite-plus/test";
import { mounted } from "@/testing/mounted";
import { Button } from "./Button";

it("takes no second press, keeps the focus and says it is busy until the work ends", async () => {
  const work = Promise.withResolvers<void>();
  const save = vi.fn(() => work.promise);
  const page = await mounted(createElement(Button, { onClick: save, busyLabel: "Saving…", children: "Save" }));
  const button = page.find("button");
  button.focus();
  await page.press(button);
  await page.press(button);
  expect(save).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.textContent).toBe("Saving…");

  await act(async () => work.resolve());
  expect(button.getAttribute("aria-busy")).toBeNull();
  expect(button.textContent).toBe("Save");
  await page.press(button);
  expect(save).toHaveBeenCalledTimes(2);
});

it("sends no form while the form is being saved, and keeps its name without other words", async () => {
  const submit = vi.fn((event: Event) => event.preventDefault());
  const form = (busy: boolean) => createElement("form", { onSubmit: submit as never }, createElement(Button, { type: "submit", busy, children: "Save" }));
  const page = await mounted(form(true));
  const button = page.find("button");
  await page.press(button);
  expect(submit).not.toHaveBeenCalled();
  expect(button.textContent).toBe("Save");
  await page.show(form(false));
  await page.press(button);
  expect(submit).toHaveBeenCalledTimes(1);
});

it("hands over the click itself, so a double click can be told from a press of a key", async () => {
  const counts: number[] = [];
  const page = await mounted(createElement(Button, { onClick: (event) => { counts.push(event.detail); }, children: "Open" }));
  await page.press(page.find("button"), 2);
  await page.press(page.find("button"), 0);
  expect(counts).toEqual([2, 0]);
});
