// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { ChatLanguageContext } from "@/components/organisms/chat/chat-language";
import { pasteAttachment } from "@/lib/composer-attachments";
import { restoreComposerDraft } from "@/lib/drafts";
import { loadLocale } from "@/lib/i18n";
import { initialState, StoreContext, type Bot, type Store } from "@/state/store";
import { Composer } from "./Composer";

const bot: Bot = {
  id: "atlas", threadId: "atlas-thread", name: "Atlas", title: "", description: "",
  color: "purple", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "claude", model: "fake" },
};
const store: Store = {
  state: { ...initialState, bots: [bot] }, dispatch: () => undefined,
  flushBotPatches: async () => null, refreshInstances: async () => undefined, refreshModels: async () => undefined,
};
const draftId = `bot:${bot.id}:${bot.threadId}`;

afterEach(async () => {
  restoreComposerDraft(draftId, { text: "", attachments: [] });
  vi.unstubAllGlobals();
  await loadLocale("en");
});

it("names everything in the message box in the language the person switches to, at once", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  restoreComposerDraft(draftId, { text: "hello", attachments: [pasteAttachment("one\ntwo")], channelMode: "goal" });
  const host = document.createElement("div");
  document.body.append(host);
  const openBox = () => {
    const root = createRoot(host), box = createElement(Composer, { bot });
    return {
      draw: (language: string) => flushSync(() => root.render(
        createElement(StoreContext, { value: store }, createElement(ChatLanguageContext, { value: language }, box)),
      )),
      close: () => flushSync(() => root.unmount()),
    };
  };
  const words = () => [...host.querySelectorAll("*")]
    .flatMap((part) => [...["aria-label", "title", "placeholder"].map((name) => part.getAttribute(name)), ...[...part.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent)])
    .filter(Boolean);

  const switching = openBox();
  switching.draw(await loadLocale("en"));
  const english = words();
  switching.draw(await loadLocale("de"));
  const switched = words();
  switching.close();
  const opened = openBox();
  opened.draw("de");
  const german = words();
  opened.close();
  host.remove();

  expect(switched).not.toEqual(english);
  expect(switched).toEqual(german);
});
