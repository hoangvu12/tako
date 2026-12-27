import { once } from "node:events";
import { createServer, request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, expect, it } from "vite-plus/test";

import type { CallFrame } from "../../../packages/shared/voice-call.ts";
import type { LiveCallState } from "../../../packages/shared/wire.ts";
import type { RawHandler } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { RequestAuth } from "../request-auth.ts";
import { CallsElsewhere, serveCallSound } from "./calls-elsewhere.ts";

const STUDIO = { id: "studio", name: "Studio PC" }, WORKSHOP = { id: "workshop", name: "Workshop PC" };
const PERSON: RequestAuth = { kind: "loopback", scopes: ["admin"] };
const RUNNING: LiveCallState = { callId: "call-1", botId: "quill", threadId: "chat", client: "desktop", service: "deepgram", startedAt: 1, status: "live", calledFrom: STUDIO };
const { calledFrom: _, ...SEEN_HERE } = RUNNING;
const BAD_LINES: Array<[string, string]> = [["is no JSON", "{oops\n"], ["never ends", `"${"a".repeat(5 * 1024 * 1024)}`]];

const closers: Array<() => void> = [];
afterEach(() => { for (const close of closers.splice(0)) close(); });

function studio() {
  const hangUps: object[] = [], shown: LiveCallState[] = [];
  const workshop = { reachable: true, call: null as LiveCallState | null, line: Object.assign(new PassThrough(), { statusCode: 200 }) };
  closers.push(() => workshop.line.destroy());
  const calls = new CallsElsewhere({
    ask: async (_device, _method, path, body) => {
      if (path === "/api/voice/call/end") hangUps.push(body);
      if (!workshop.reachable) throw new DeviceLinkError(504, "Workshop PC did not answer.");
      return path === "/api/voice/call/end" ? { status: 200, body: {} } : { status: 201, body: { call: RUNNING, sound: { kind: "relay", outputRate: 24_000 } } };
    },
    callOn: async () => workshop.call,
    link: { rawRequest: async () => workshop.line as unknown as IncomingMessage },
    self: () => STUDIO,
    nameOf: () => WORKSHOP.name,
    broadcast: (_device, call) => { shown.push(call); },
  });
  return { calls, workshop, hangUps, shown };
}

it("tells a hang-up again until the other computer has it, and shows that call to nobody meanwhile", async () => {
  const { calls, workshop, hangUps, shown } = studio();
  await calls.start(WORKSHOP, PERSON, undefined, {});
  workshop.reachable = false;
  expect(calls.end("call-1")).toMatchObject({ callId: "call-1", status: "ended", endReason: "hung-up" });
  await calls.hangUpAgain(WORKSHOP.id);
  calls.told(WORKSHOP.id, { ...RUNNING, paused: true });
  expect(calls.current()).toBeNull();
  expect(shown.map(({ status }) => status)).toEqual(["ended"]);
  workshop.reachable = true;
  await calls.hangUpAgain(WORKSHOP.id);
  await calls.hangUpAgain(WORKSHOP.id);
  expect(hangUps).toEqual(Array.from({ length: hangUps.length }, () => ({ callId: "call-1", why: "hung-up" })));
  expect(hangUps).toHaveLength(2);
});

it("hangs up a call made here that nobody here is on, and only shows one made on the other computer", async () => {
  const { calls, workshop, hangUps, shown } = studio();
  workshop.call = { ...RUNNING, paused: true };
  await calls.askAgain(WORKSHOP.id);
  expect(calls.current()).toBeNull();
  expect(hangUps).toEqual([{ callId: "call-1", why: "hung-up" }]);

  const theirs = { ...SEEN_HERE, callId: "call-2", calledFrom: WORKSHOP };
  workshop.call = { ...SEEN_HERE, callId: "call-2" };
  await calls.askAgain(WORKSHOP.id);
  expect(calls.current()).toEqual(theirs);
  expect(shown).toEqual([theirs]);
  expect(hangUps).toHaveLength(1);
});

it.each(BAD_LINES)("tells the page the other computer can't be reached when its sound line %s", async (_what, line) => {
  const { calls, workshop } = studio();
  await calls.start(WORKSHOP, PERSON, undefined, {});
  const told: CallFrame[] = [];
  calls.soundOf("call-1", PERSON)!({ sound: () => {}, tell: (frame) => told.push(frame), close: () => {} });
  workshop.line.write('{"type":"open"}\n');
  workshop.line.write(line);
  await expect.poll(() => told, { timeout: 5_000 }).toEqual([{ type: "open" }, { type: "ended", trouble: "bot-away", device: "Workshop PC" }]);
});

it.each([...BAD_LINES, ["comes from a later version", '{"type":"not-made-yet"}\n']])("cuts the caller's sound line and holds the call when that line %s", async (_what, line) => {
  let serve: RawHandler | undefined;
  const heard: number[] = [], gone: boolean[] = [];
  serveCallSound({ handleRawRequest: (_name, handler) => { serve = handler; } }, () => () => ({ sound: (pcm) => heard.push(pcm.length), heard: () => {}, pause: () => {}, gone: (left) => gone.push(left) }));
  const server = createServer((req, res) => serve!(req, res, { id: STUDIO.id, address: "", ownAddress: "" })).listen(0, "127.0.0.1");
  closers.push(() => { server.closeAllConnections(); server.close(); });
  await once(server, "listening");
  const caller = request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, method: "POST" });
  caller.on("error", () => {});
  caller.write(`${JSON.stringify(Buffer.alloc(320).toString("base64"))}\n`);
  const [answer] = await once(caller, "response") as [IncomingMessage];
  answer.on("error", () => {}).resume();
  await expect.poll(() => heard).toEqual([320]);
  caller.write(line);
  await expect.poll(() => [answer.closed, answer.complete, gone], { timeout: 5_000 }).toEqual([true, false, [false]]);
});
