import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { WorkingMascot } from "./WorkingMascot";

const draw = (props: Partial<Parameters<typeof WorkingMascot>[0]> = {}) =>
  renderToStaticMarkup(createElement(WorkingMascot, { bot: { id: "nova", color: "green", look: "headphones" }, size: 26, ...props }));

describe("the working mascot", () => {
  it("is the bot's own tako in its look", () => {
    expect(draw()).toContain('data-look="headphones"');
  });

  it("is the bot's own picture when it has one", () => {
    const avatarUrl = "/api/attachments/cat.png";
    expect(draw({ bot: { id: "nova", color: "green", avatarUrl, avatarCrop: "circle" } })).toContain(`src="${avatarUrl}"`);
    expect(draw({ bot: { id: "nova", color: "green", avatarUrl, avatarCrop: "mascot" } })).not.toContain(avatarUrl);
  });

  it("shows the state its bot's sidebar row shows", () => {
    expect(draw({ bot: { id: "nova", color: "green", busy: true } })).toContain('data-state="working"');
    expect(draw({ bot: { id: "nova", color: "green", busy: false } })).toContain('data-state="idle"');
  });
});
