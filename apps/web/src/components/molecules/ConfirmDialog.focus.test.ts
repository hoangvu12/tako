// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { ConfirmDialog, type ConfirmTone } from "./ConfirmDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

async function render(tone: ConfirmTone | undefined, pending = false) {
  await act(async () => root.render(createElement(ConfirmDialog, {
    open: true, title: "Delete Nova?", body: "This can't be undone.", confirmLabel: "Delete", tone, pending, onCancel: () => {}, onConfirm: () => {},
  })));
}
const focused = () => document.activeElement?.textContent;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

describe("a confirm's first focus", () => {
  it("lands on Cancel for a danger confirm, so Enter cannot delete", async () => {
    await render("danger");
    expect(focused()).toBe("Cancel");
  });

  it("treats a confirm without a tone as danger", async () => {
    await render(undefined);
    expect(focused()).toBe("Cancel");
  });

  it("lands on the confirm button for a neutral confirm", async () => {
    await render("neutral");
    expect(focused()).toBe("Delete");
  });

  it("goes back to Cancel when a danger confirm stops pending", async () => {
    await render("danger", true);
    expect(document.activeElement?.getAttribute("role")).toBe("alertdialog");
    await render("danger", false);
    expect(focused()).toBe("Cancel");
  });
});
