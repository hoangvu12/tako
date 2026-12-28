// @vitest-environment happy-dom
import { createElement } from "react";
import { expect, it, vi } from "vite-plus/test";
import { mounted } from "@/testing/mounted";
import { TextField } from "./TextField";

it("saves with Enter, but not with the Enter that confirms a word being composed", async () => {
  const save = vi.fn();
  const page = await mounted(createElement(TextField, { value: "にほん", onValueChange: () => undefined, onEnter: save, "aria-label": "Name" }));
  const field = page.find("input");
  await page.type(field, "Enter", { isComposing: true });
  await page.type(field, "Enter", { keyCode: 229 } as KeyboardEventInit);
  expect(save).not.toHaveBeenCalled();
  await page.type(field, "Enter");
  expect(save).toHaveBeenCalledTimes(1);
});
