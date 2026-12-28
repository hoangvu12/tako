import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { MessageActions } from "./MessageActions";

type Props = Parameters<typeof MessageActions>[0];

const render = (props: Partial<Omit<Props, "children">> = {}) =>
  renderToStaticMarkup(
    createElement(MessageActions, {
      side: "bot",
      at: 1,
      menu: [],
      ...props,
      children: [
        createElement("button", { type: "button", key: "reply" }, "reply"),
        createElement("button", { type: "button", key: "copy" }, "copy"),
      ],
    }),
  );

describe("MessageActions", () => {
  it("drops the more button when nothing is in the menu", () => {
    expect(render()).not.toContain('aria-haspopup="menu"');
  });
});
