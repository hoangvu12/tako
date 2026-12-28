// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vite-plus/test";
import { draftText, prependComposerDraft, restoreComposerDraft, setDraft, useDraftAttachments, useDraftPart, editDraft } from "./drafts";
import { savedHereIfAllowed } from "./saved";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => { await act(async () => root?.unmount()); document.body.replaceChildren(); });

async function show(id: string, oldId?: string) {
  let draws = 0;
  function Empty() {
    useDraftAttachments(id, oldId);
    draws += 1;
    return useDraftPart(id, (text) => text.trim() === "") ? "empty" : "not empty";
  }
  const place = document.body.appendChild(document.createElement("div"));
  root = createRoot(place);
  await act(async () => root!.render(createElement(Empty)));
  return { says: () => place.textContent, draws: () => draws };
}

it("tells of typing at once, and draws again only when the answer changes", async () => {
  const box = await show("bot:typing:thread");
  const before = box.draws();
  for (const text of ["P", "Pa", "Pac", "Pack"]) await act(async () => editDraft("bot:typing:thread", text));
  expect(box.says()).toBe("not empty");
  expect(box.draws()).toBe(before + 1);
  await act(async () => editDraft("bot:other:thread", "elsewhere"));
  expect(box.draws()).toBe(before + 1);
  await act(async () => editDraft("bot:typing:thread", ""));
  expect(box.says()).toBe("empty");
});

it("shows words put back in front of the draft", async () => {
  const box = await show("bot:back:thread");
  await act(async () => prependComposerDraft("bot:back:thread", "did not go"));
  expect(box.says()).toBe("not empty");
});

it("takes over what was written under the bot's old name, once", async () => {
  setDraft(savedHereIfAllowed(), "bot:moved", "half a thought");
  const box = await show("bot:moved:thread", "bot:moved");
  expect(box.says()).toBe("not empty");
  expect([draftText("bot:moved"), draftText("bot:moved:thread")]).toEqual(["", "half a thought"]);
});

it("brings a restored draft's words and picture back in one step, so Send never sees only half of it", async () => {
  const id = "bot:whole:thread", seen: string[] = [];
  function WhatSendWouldTake() {
    const [attachments] = useDraftAttachments(id);
    const hasWords = useDraftPart(id, (text) => text !== "");
    seen.push(`${hasWords ? "words" : "no words"}, ${attachments.length} pictures`);
    return null;
  }
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(WhatSendWouldTake)));
  seen.length = 0;
  restoreComposerDraft(id, { text: "look", attachments: [{ kind: "image", id: "p", path: "/tmp/p.png", name: "p.png", size: 1, mime: "image/png" }] });
  await act(async () => {});
  expect(seen).toEqual(["words, 1 pictures"]);
});
