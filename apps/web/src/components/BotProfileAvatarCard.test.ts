import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import { StoreProvider, type Bot } from "@/state/store";
import { TAKO_LOOK_IDS } from "../../../../packages/shared/tako-looks";
import { BotProfileAvatarCard } from "./BotProfileAvatarCard";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Maus",
    title: "Maus",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

function renderCard(bot: Bot) {
  return renderToStaticMarkup(
    createElement(
      StoreProvider,
      null,
      createElement(BotProfileAvatarCard, {
        bot,
        activeState: "idle",
        mascotMotion: null,
        onPatch: vi.fn(),
      }),
    ),
  );
}

describe("BotProfileAvatarCard look picker", () => {
  const pressed = (markup: string) => markup.match(/aria-label="([^"]+) look" aria-pressed="true"/)?.[1];

  it("offers every look, labeled by name", () => {
    const markup = renderCard(makeBot());

    expect(markup).toContain(">Item<");
    expect(markup.match(/aria-label="[^"]+ look" aria-pressed/g)).toHaveLength(TAKO_LOOK_IDS.length);
    expect(markup).toContain('aria-label="Shark hood look"');
  });

  it("marks the bot's look pressed, and plain for a bot saved before looks or wearing a dropped hat", () => {
    expect(pressed(renderCard(makeBot({ look: "heart-eyes" })))).toBe("Heart eyes");
    expect(pressed(renderCard(makeBot({ look: "wind-up-key" })))).toBe("Plain");
    expect(pressed(renderCard(makeBot({ mascotBody: "starry" })))).toBe("Plain");
  });

  it("offers zoom and drag framing for a custom image", () => {
    const markup = renderCard(makeBot({
      avatarUrl: "/api/attachments/cat.webp",
      avatarCrop: "circle",
      avatarZoom: 1.5,
    }));
    expect(markup).toContain('aria-label="Zoom avatar"');
    expect(markup).toContain("Drag the picture to reposition it");
    expect(markup).toContain("150%");
    expect(markup).toContain("Reset framing");
  });

  it("hides zoom controls for the mascot", () => {
    const markup = renderCard(makeBot());
    expect(markup).not.toContain('aria-label="Zoom avatar"');
  });

  it("hides the look picker for every flat crop, which has no tako to wear one", () => {
    for (const crop of ["circle", "rounded", "square"] as const) {
      expect(renderCard(makeBot({ avatarCrop: crop }))).not.toContain(">Item<");
    }
  });
});
