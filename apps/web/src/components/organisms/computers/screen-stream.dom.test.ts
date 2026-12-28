// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ScreenOpened } from "../../../../../../packages/shared/screens";
import { closeDeviceScreen, deviceScreen, type DeviceScreen } from "./screen-stream";

const PATH = { viewer: "100.64.0.1", watched: "100.64.0.2" };
const READY: ScreenOpened = { state: "ready", path: PATH, displays: [{ id: "1", width: 1920, height: 1080 }] };

class Peer extends EventTarget {
  static made: Peer[] = [];
  channel = Object.assign(new EventTarget(), {
    readyState: "connecting",
    sent: [] as unknown[],
    send(text: string) { this.sent.push(JSON.parse(text)); },
  });
  sctp = { transport: { iceTransport: Object.assign(new EventTarget(), { getSelectedCandidatePair: () => null }) } };
  connectionState = "new";
  iceGatheringState = "complete";
  localDescription = { sdp: "v=0\r\n" };
  closed = false;
  constructor() { super(); Peer.made.push(this); }
  createDataChannel() { return this.channel; }
  addTransceiver() { return { setCodecPreferences() {} }; }
  async setLocalDescription() {}
  async setRemoteDescription() {}
  close() { this.closed = true; }
  channelOpens() { this.channel.readyState = "open"; this.channel.dispatchEvent(new Event("open")); }
  hears(message: unknown) { this.channel.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) })); }
  told() { return this.channel.sent.filter((message) => !("ping" in (message as object))); }
}

let screen: DeviceScreen;
let leave: () => void;
let asked: { action: string; body: Record<string, unknown> }[];
let answer: Record<string, () => unknown>;
const actions = () => asked.map((one) => one.action);
const passes = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers();
  Peer.made = [];
  asked = [];
  answer = { open: () => READY, still: () => ({ image: "data:image/png;base64,A" }), watch: () => ({ answer: "v=0\r\n" }), stop: () => ({}) };
  vi.stubGlobal("RTCPeerConnection", Peer);
  vi.stubGlobal("RTCRtpReceiver", { getCapabilities: () => ({ codecs: [] }) });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const action = url.split("/").at(-1)!;
    asked.push({ action, body: JSON.parse(init.body as string) });
    return Response.json(await answer[action]!());
  });
  screen = deviceScreen("studio");
  leave = screen.retain();
  await passes();
});
afterEach(() => {
  leave();
  closeDeviceScreen("studio");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a stream that is stopped while it starts", () => {
  it("asks the other device for nothing when it was stopped before this computer listed its encoders", async () => {
    let listed!: () => void;
    vi.stubGlobal("VideoEncoder", { isConfigSupported: () => new Promise<void>((resolve) => { listed = resolve; }) });
    screen.watch();
    await passes();
    expect(screen.read()).toMatchObject({ watching: true, stream: null });
    screen.stop();
    listed();
    await passes();
    expect(screen.read()).toMatchObject({ watching: false, ended: null });
    expect(actions()).not.toContain("watch");

    screen.watch();
    await passes();
    expect(actions()).toContain("watch");
  });

  it("ends that very stream on the other device, and its late failure leaves the next one alone", async () => {
    let fails!: (error: Error) => void;
    answer.watch = () => new Promise((_, reject) => { fails = reject; });
    screen.watch();
    await passes();
    screen.stop();
    await passes();

    expect(asked.at(-1)).toEqual({ action: "stop", body: { id: asked.find((one) => one.action === "watch")!.body.id } });
    expect(screen.read()).toMatchObject({ watching: false, stream: null, ended: null });
    expect(Peer.made[0]!.closed).toBe(true);
    answer.watch = () => ({ answer: "v=0\r\n" });
    screen.watch();
    await passes();
    fails(new Error("too late"));
    await passes();
    expect(screen.read()).toMatchObject({ watching: true, ended: null });
    expect(Peer.made[1]!.closed).toBe(false);
  });

  it("lets a new stream begin only once the other device heard the stop", async () => {
    answer.watch = () => new Promise(() => {});
    let heard!: (nothing: object) => void;
    answer.stop = () => new Promise((resolve) => { heard = resolve; });
    screen.watch();
    await passes();
    screen.stop();
    screen.watch();
    await passes();
    expect(actions().filter((action) => action === "watch")).toHaveLength(1);

    heard({});
    await passes();
    expect(actions().slice(-2)).toEqual(["stop", "watch"]);
  });
});

describe("taking control", () => {
  beforeEach(async () => {
    screen.watch();
    await passes();
  });

  it("keeps a click made before the connection is there and sends it once it is", async () => {
    screen.control(true);
    expect(Peer.made[0]!.told()).toEqual([]);
    Peer.made[0]!.channelOpens();
    expect(Peer.made[0]!.told()).toEqual([{ control: true }]);
    Peer.made[0]!.hears({ control: "on" });
    expect(screen.read().control).toBe("yes");
  });

  it("gives up after five seconds, and says it didn't work", async () => {
    Peer.made[0]!.channelOpens();
    screen.control(true);
    for (let second = 0; second < 5; second += 1) {
      Peer.made[0]!.hears({ pong: true });
      await passes(1_000);
    }
    expect(screen.read()).toMatchObject({ watching: true, control: "no", controlLost: "failed" });
    expect(Peer.made[0]!.told().at(-1)).toEqual({ control: false });
  });

  it("gives an On that comes after the person gave control back straight back again", () => {
    Peer.made[0]!.channelOpens();
    screen.control(true);
    screen.control(false);
    Peer.made[0]!.hears({ control: "on" });
    expect(screen.read().control).toBe("no");
    expect(Peer.made[0]!.told()).toEqual([{ control: true }, { control: false }, { control: false }]);
  });
});

describe("the picture at rest", () => {
  it("goes once the other device no longer shares its screen", async () => {
    expect(screen.read().stills).toEqual({ 1: "data:image/png;base64,A" });
    answer.open = () => ({ state: "off", path: PATH });
    screen.watch();
    await passes();
    Peer.made[0]!.channelOpens();
    Peer.made[0]!.hears({ ended: "off" });
    await passes();
    expect(screen.read()).toMatchObject({ access: "off", watching: false });
    expect(screen.read().stills).toEqual({});
  });

  it.each(["stopped-there", "replaced"])("isn't asked for again after %s", async (ended) => {
    screen.watch();
    await passes();
    asked = [];
    Peer.made[0]!.channelOpens();
    Peer.made[0]!.hears({ ended });
    await passes();
    expect(screen.read()).toMatchObject({ access: "ready", watching: false, ended });
    expect(actions()).toEqual(["open"]);
  });

  it("is asked for once when the tab is left and shown again before the answer", async () => {
    asked = [];
    const other = deviceScreen("laptop");
    other.retain()();
    const leaveOther = other.retain();
    await passes();
    expect(actions()).toEqual(["open", "still"]);
    leaveOther();
    closeDeviceScreen("laptop");
  });
});
