import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { AppState } from "@/state/store";
import { sendPointed } from "./send-pointed";
import type { PointAct } from "./types";

const record = { source: "screen", app: "Edge", window: "", page: "", url: "", kind: "button", label: "Order", value: "", link: "", text: "", selection: "" } as const;
const act = (sendId: string): PointAct => ({ kind: "point", botId: "nova", threadId: "t1", sendId, text: "What is this?", picks: [{ record, picture: { type: "image/png", bytes: new Uint8Array([1]) } }] });
let bots: Array<{ id: string; threadId: string }>, uploads: Array<() => void>, sent: string[];
const point = (sendId: string) => sendPointed(act(sendId), () => ({ bots }) as AppState, (action) => { sent.push((action as { sendId: string }).sendId); });
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  bots = [{ id: "nova", threadId: "t1" }];
  uploads = [];
  sent = [];
  vi.stubGlobal("fetch", () => new Promise((resolve) => uploads.push(() => resolve(Response.json({ path: "/files/a.png", mime: "image/png", bytes: 1 })))));
});
afterEach(() => { vi.unstubAllGlobals(); });

it("sends what was pointed at once its picture is uploaded, one message after the other", async () => {
  point("s1");
  point("s2");
  await vi.waitFor(() => expect(uploads).toHaveLength(1));
  expect(sent).toEqual([]);
  uploads[0]!();
  await vi.waitFor(() => expect(uploads).toHaveLength(2));
  expect(sent).toEqual(["s1"]);
  uploads[1]!();
  await vi.waitFor(() => expect(sent).toEqual(["s1", "s2"]));
});

it("neither uploads nor sends once the chat it was for is gone", async () => {
  point("s1");
  point("s2");
  await vi.waitFor(() => expect(uploads).toHaveLength(1));
  bots = [{ id: "nova", threadId: "t9" }];
  uploads[0]!();
  await settled();
  expect(uploads).toHaveLength(1);
  expect(sent).toEqual([]);
});
