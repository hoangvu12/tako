// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { splitTranscriptAttachments, type ImageAttachment } from "@/lib/composer-attachments";
import { appendDraftAttachments, getDraftAttachments, isDraftAttachmentPending } from "@/lib/drafts";
import { setLocale } from "@/lib/i18n";
import { removePlacedAttachment } from "@/lib/placed-upload";
import { forgetMarkedPictures } from "@/lib/unsent-marks";
import { BotEditorStore, initialState, type Bot, type InstanceInfo } from "@/state/store";
import { sealKeySigningInput } from "../../../../../../packages/shared/saved-secrets";
import { ComposerMarksNotSent } from "@/components/organisms/composer/ComposerFailedSends";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";
import type { ViewerImage } from "@/components/organisms/attachments/MessageImages";
import { PictureMarking } from "./PictureMarking";

const engine = (images: boolean): InstanceInfo => ({
  instanceId: "here", driverKind: "claudeAgent", displayName: "Desk AI", access: "subscription",
  snapshot: { state: "available", version: "2.1.300", authenticated: true },
  models: { default: "desk-model", options: [{ id: "desk-model", label: "desk-model" }] }, capabilities: { effortLevels: [], images },
});
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green",
  modelSelection: { instanceId: "here", model: "desk-model" }, notifications: true, unread: false, messages: [] };
const page: ViewerImage = { src: "/api/attachments/page.png", name: "page.png", path: "/files/page.png" };

const later: Bot = { ...juniper, id: "sorrel", threadId: "other-thread", name: "Sorrel" };
const waiting: ImageAttachment = { kind: "image", id: "waiting", path: "/files/waiting.png", name: "waiting.png", size: 3, mime: "image/png" };

let root: Root;
const onClose = vi.fn();
const dispatch = vi.fn();
let uploads: Array<(response: Response) => void>;
let vaultSaves: Array<(response: Response) => void>;

async function show({ canWrite = true, seesPictures = true, image = page as ViewerImage | null, images = undefined as ViewerImage[] | undefined, bot = juniper } = {}) {
  const value = { state: { ...initialState, connected: true, instances: [engine(seesPictures)], bots: [bot] },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const viewer = [
    createElement(ComposerMarksNotSent, { key: "not-sent", draftId: `bot:${bot.id}:${bot.threadId}` }),
    image && createElement(AttachmentPreviewDialog, { key: "viewer", image, images, onClose }),
  ];
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(PictureMarking, { bot, canWrite, children: viewer }) })));
  const picture = document.querySelector<HTMLImageElement>("[data-media-viewer] img");
  if (!picture) return;
  Object.defineProperty(picture, "naturalWidth", { value: 400 });
  Object.defineProperty(picture, "naturalHeight", { value: 300 });
  await act(async () => { picture.dispatchEvent(new Event("load")); });
}

const button = (label: string) => document.querySelector<HTMLButtonElement>(`[data-media-viewer] button[aria-label="${label}"]`);
const badges = () => [...document.querySelectorAll('[data-media-viewer] button[aria-label^="Edit "]')].map((badge) => badge.getAttribute("aria-label"));
const field = () => document.querySelector<HTMLTextAreaElement>("[data-media-viewer] textarea");
const press = (key: string, mods: KeyboardEventInit = {}) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })); });

async function clickAt(clientX: number, clientY: number) {
  const surface = document.querySelector("[data-picture-marks]")!;
  for (const type of ["pointerdown", "pointerup"]) await act(async () => { surface.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX, clientY })); });
}

async function write(note: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), note);
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function markUp(note: string) {
  if (!document.querySelector('[data-picture-marks="drawing"]')) await act(async () => button("Mark up image")!.click());
  await clickAt(200, 200);
  await write(note);
  await press("Enter");
}

const send = () => act(async () => [...document.querySelectorAll<HTMLButtonElement>("[data-media-viewer] button")].find((one) => one.textContent?.endsWith("Send"))!.click());
const uploadStarts = (count = 1) => act(async () => { await vi.waitFor(() => expect(uploads).toHaveLength(count)); });
const answerUpload = (response: Response) => act(async () => {
  uploads.at(-1)!(response);
  await new Promise((done) => setTimeout(done));
});
const saved = () => Response.json({ path: "/files/0f0e0d0c-0b0a-4908-8706-050403020100.png", mime: "image/png", bytes: 3 });
const refused = () => Response.json({ error: "no room" }, { status: 400 });
const sentTexts = () => dispatch.mock.calls.map(([action]) => action).filter(({ type }) => type === "send").map(({ text }) => text as string);
const waitingIds = () => getDraftAttachments(localStorage, "bot:juniper:thread").map(({ id }) => id);

async function serverSealKey() {
  const curve = { namedCurve: "P-256" };
  const identity = await crypto.subtle.generateKey({ name: "ECDSA", ...curve }, true, ["sign", "verify"]);
  const box = await crypto.subtle.generateKey({ name: "ECDH", ...curve }, true, ["deriveBits"]);
  const own = await crypto.subtle.exportKey("jwk", identity.publicKey), { x, y } = await crypto.subtle.exportKey("jwk", box.publicKey);
  const key = { version: 1, keyId: "test", x: x!, y: y!, identity: `${own.x}.${own.y}` };
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, identity.privateKey, sealKeySigningInput(key, key.identity));
  return { ...key, signature: Buffer.from(signature).toString("base64url") };
}

async function storeKey() {
  await act(async () => document.querySelector<HTMLButtonElement>("[data-vault-key-store]")!.click());
  await act(async () => { await vi.waitFor(() => expect(vaultSaves).toHaveLength(1)); });
}
const vaultAnswers = () => act(async () => {
  vaultSaves[0]!(Response.json({ secret: {} }));
  await new Promise((done) => setTimeout(done, 50));
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setLocale("en");
  uploads = [];
  vaultSaves = [];
  dispatch.mockReset();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === "POST" && String(url).startsWith("/api/attachments")) return new Promise((answer) => uploads.push(answer));
    if (url === "/api/saved-secrets") return new Promise((answer) => vaultSaves.push(answer));
    return Response.json(url === "/api/seal-key" ? { sealKey: await serverSealKey() } : {});
  }));
  vi.stubGlobal("Path2D", class { roundRect() {} });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 400, height: 300 }));
  Object.defineProperty(document, "fonts", { configurable: true, value: Object.assign(new EventTarget(), { load: async () => [] }) });
  Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, value: true });
  const strokes = Object.fromEntries(["drawImage", "save", "restore", "stroke", "fill", "setLineDash", "fillText"].map((name) => [name, () => {}]));
  const pen = { ...strokes, measureText: () => ({ actualBoundingBoxAscent: 9 }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["png"], { type: "image/png" })));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300));
  Element.prototype.setPointerCapture ??= () => {};
  onClose.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  forgetMarkedPictures();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("marking up a picture in the viewer", () => {
  it("offers the pencil only where the person can write to a bot that sees pictures", async () => {
    await show();
    expect(button("Mark up image")).not.toBeNull();
    await show({ canWrite: false });
    expect(button("Mark up image")).toBeNull();
    await show({ seesPictures: false });
    expect(button("Mark up image")).toBeNull();
    await show({ image: { src: "https://example.com/page.png", name: "page.png" } });
    expect(button("Mark up image")).toBeNull();
  });

  it("keeps a note on Enter, drops an empty mark on Esc and takes back a changed note on Esc, without closing", async () => {
    await show();
    await act(async () => button("Mark up image")!.click());
    await clickAt(100, 100);
    await press("Escape");
    expect(field()).toBeNull();
    expect(badges()).toEqual([]);

    await clickAt(100, 100);
    await write("greener");
    await press("Enter");
    expect(field()).toBeNull();
    expect(badges()).toEqual(["Edit 1: greener"]);

    await act(async () => button("Edit 1: greener")!.click());
    await write("redder");
    await press("Escape");
    expect(badges()).toEqual(["Edit 1: greener"]);
    expect(onClose).not.toHaveBeenCalled();

    await press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("still has the unsent marks when the picture is opened again", async () => {
    const image = { ...page, messageId: "opened-twice" };
    await show({ image });
    await markUp("bigger");
    await show({ image: null });
    expect(document.querySelector("[data-media-viewer]")).toBeNull();
    await show({ image });
    expect(badges()).toEqual(["Edit 1: bigger"]);
  });

  it("keeps the marks with their own picture when another message or bot shows the same file", async () => {
    const mine = { ...page, messageId: "first" };
    await show({ image: mine });
    await markUp("only here");
    await show({ image: null });
    await show({ image: { ...page, messageId: "second" } });
    expect(badges()).toEqual([]);
    await show({ image: null });
    await show({ image: mine, bot: later });
    expect(badges()).toEqual([]);
    await show({ image: null });
    await show({ image: mine });
    expect(badges()).toEqual(["Edit 1: only here"]);
  });
});

describe("sending a marked picture", () => {
  it("holds a waiting picture back from an ordinary send and takes it out of its own draft, also after the chat was left", async () => {
    appendDraftAttachments("bot:juniper:thread", [waiting]);
    await show({ image: { ...page, waitingAttachmentId: "waiting" } });
    await markUp("crop this");
    await send();
    expect(isDraftAttachmentPending("bot:juniper:thread")).toBe(true);
    await uploadStarts();

    await show({ image: null, bot: later });
    await answerUpload(saved());
    expect(sentTexts()).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "send", botId: "juniper", threadId: "thread" }));
    expect(waitingIds()).toEqual([]);
    expect(isDraftAttachmentPending("bot:juniper:thread")).toBe(false);
  });

  it("leaves a waiting picture ready to send when the upload fails", async () => {
    appendDraftAttachments("bot:juniper:thread", [{ ...waiting, id: "waiting-again" }]);
    await show({ image: { ...page, waitingAttachmentId: "waiting-again" } });
    await markUp("crop this");
    await send();
    await uploadStarts();
    await answerUpload(refused());
    expect(sentTexts()).toEqual([]);
    expect(waitingIds()).toEqual(["waiting-again"]);
    expect(isDraftAttachmentPending("bot:juniper:thread")).toBe(false);
    expect(badges()).toEqual(["Edit 1: crop this"]);
  });

  it("sends the picture on show when its address no longer loads", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(new Error("gone"));
    await show({ image: { src: "blob:gone", name: "page.png", messageId: "just-sent" } });
    await markUp("still here");
    await send();
    await uploadStarts();
    await answerUpload(saved());
    expect(sentTexts()).toHaveLength(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks about a key in a note before anything is uploaded, and goes back to the marks", async () => {
    await show({ image: { ...page, messageId: "with-key" } });
    await markUp("use sk-ant-ZZtestFAKE0123456789 here");
    await send();
    expect(document.querySelector("[data-vault-key-masked]")?.textContent).toBe("sk-ant••••6789");
    await act(async () => { document.querySelector("[data-vault-key-name]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(badges()).toEqual(["Edit 1: use sk-ant-ZZtestFAKE0123456789 here"]);
    expect(uploads).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();

    await send();
    await act(async () => document.querySelector<HTMLButtonElement>("[data-vault-key-as-is]")!.click());
    await uploadStarts();
    await answerUpload(saved());
    expect(sentTexts()[0]).toContain("1. use sk-ant-ZZtestFAKE0123456789 here");
  });

  it("says in the chat that a picture did not go when the viewer was already closed, and keeps its marks", async () => {
    const image = { ...page, messageId: "closed-early" };
    await show({ image });
    await markUp("too late");
    await send();
    await uploadStarts();
    await show({ image: null });
    await answerUpload(refused());
    expect(document.body.textContent).toContain("page.png");
    expect(document.body.textContent).toContain("Your marks are still on it.");
    await show({ image: null, bot: later });
    expect(document.body.textContent).not.toContain("Your marks are still on it.");
    await show({ image });
    expect(badges()).toEqual(["Edit 1: too late"]);
  });

  it("sends the stored key's name with the picture it was asked about", async () => {
    await show({ image: { ...page, messageId: "stored" } });
    await markUp("use sk-ant-ZZtestFAKE0123456789 here");
    await send();
    await storeKey();
    await vaultAnswers();
    await uploadStarts();
    await answerUpload(saved());
    expect(sentTexts()[0]).toContain("1. use [ANTHROPIC_API_KEY](tako://vault/ANTHROPIC_API_KEY) here");
  });

  it("sends nothing when the question is closed while the vault saves, also with another picture open by then", async () => {
    const images = [{ ...page, id: "0", messageId: "asked" }, { ...page, id: "1", messageId: "beside" }];
    await show({ image: images[0]!, images });
    await markUp("use sk-ant-ZZtestFAKE0123456789 here");
    await press("ArrowRight");
    await markUp("fine");
    await press("ArrowLeft");
    await send();
    await storeKey();
    await press("Escape");
    await press("ArrowRight");
    await vaultAnswers();
    expect(uploads).toEqual([]);
    expect(badges()).toEqual(["Edit 1: fine"]);
    await press("ArrowLeft");
    expect(badges()).toEqual(["Edit 1: use sk-ant-ZZtestFAKE0123456789 here"]);
  });

  it("sends nothing when the picture changed while the vault saves", async () => {
    await show({ image: { ...page, messageId: "before" } });
    await markUp("use sk-ant-ZZtestFAKE0123456789 here");
    await send();
    await storeKey();
    await show({ image: { ...page, messageId: "after" } });
    await vaultAnswers();
    expect(uploads).toEqual([]);
    await show({ image: { ...page, messageId: "before" } });
    expect(badges()).toEqual(["Edit 1: use sk-ant-ZZtestFAKE0123456789 here"]);
  });

  it.each(["Clear all", "Remove"])("forgets that a picture did not go once its marks are gone: %s", async (label) => {
    const image = { ...page, messageId: label };
    await show({ image });
    await markUp("first try");
    await send();
    await uploadStarts();
    await answerUpload(refused());
    await act(async () => button("Edits")!.click());
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === label)!.click());
    await markUp("something new");
    await show({ image: null });
    expect(document.body.textContent).not.toContain("Your marks are still on it.");
  });

  it("drops the marks of a waiting picture that is taken out of the message box", async () => {
    const image = { ...page, waitingAttachmentId: "taken-out" };
    appendDraftAttachments("bot:juniper:thread", [{ ...waiting, id: "taken-out" }]);
    await show({ image });
    await markUp("never mind");
    await act(async () => removePlacedAttachment("bot:juniper:thread", "taken-out", "thread"));
    expect(badges()).toEqual([]);
  });

  it("keeps a line break in front of words that only look like the start of a picture tag", async () => {
    const note = "Print this:\n<attached-image is what it says";
    await show({ image: { ...page, messageId: "words" } });
    await markUp(note);
    await send();
    await uploadStarts();
    await answerUpload(saved());
    expect(sentTexts()[0]).toMatch(new RegExp(`${note}$`));
  });

  it("does not let a picture tag on its own line in a note become a second picture", async () => {
    await show({ image: { ...page, messageId: "tag" } });
    await markUp('Print this:\n<attached-image path="/files/other.png" name="other.png" />');
    await send();
    await uploadStarts();
    await answerUpload(saved());
    expect(splitTranscriptAttachments(sentTexts()[0]!).images).toHaveLength(1);
  });

  it.each([
    "Remove the <!-- marker",
    "```\nkeep this\n```",
    '<attached-image path="/files/other.png" name="other.png" />',
  ])("sends one picture and the note letter for letter: %s", async (note) => {
    await show({ image: { ...page, messageId: note } });
    await markUp(note);
    await send();
    await uploadStarts();
    await answerUpload(saved());
    const { images, display } = splitTranscriptAttachments(sentTexts()[0]!);
    expect(images.map(({ path }) => path)).toEqual(["/files/0f0e0d0c-0b0a-4908-8706-050403020100.png"]);
    expect(display).toBe(`1. ${note}`);
  });
});
