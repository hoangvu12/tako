import { randomUuid } from "@/lib/random-uuid";
import type { DeviceDisplay, ScreenControlRefusal, ScreenEnd, ScreenInput, ScreenOpened, ScreenPath, ScreenStill, ScreenWatching, ViewerMessage, WatchedMessage } from "../../../../../../packages/shared/screens";
import { candidatesGathered, watchForOtherPath, keepUdpCandidatesFrom } from "../../../../../desktop/screens/tailnet-path.mjs";
import { ApiError, api } from "@/state/api";

const LIVE_LINGER_MS = 10_000;
const PING_MS = 500;
const SILENT_MS = 5_000;
const CONNECT_WITHIN_MS = 15_000;
const CONTROL_WITHIN_MS = 5_000;
const LOOK_AGAIN_MS = 5_000;

export type ScreenProblem = "older" | "app-closed" | "no-answer";

export interface DeviceScreenState {
  access: "opening" | "ready" | "locked" | "off" | ScreenProblem;
  displays: DeviceDisplay[];
  display: string | null;
  stills: Record<string, string>;
  watching: boolean;
  stream: MediaStream | null;
  ended: ScreenEnd | null;
  control: "no" | "starting" | "yes";
  controlLost: "person" | "failed" | null;
  refused: ScreenControlRefusal | null;
}

const AT_REST = { watching: false, stream: null, control: "no", controlLost: null, refused: null } as const;
const FRESH: DeviceScreenState = { ...AT_REST, access: "opening", displays: [], display: null, stills: {}, ended: null };

export interface DeviceScreen {
  read(): DeviceScreenState;
  subscribe(listener: () => void): () => void;
  retain(): () => void;
  choose(display: string): void;
  watch(): void;
  stop(): void;
  control(on: boolean): void;
  act(input: ScreenInput): void;
}

function problemOf(error: unknown): ScreenProblem {
  const status = error instanceof ApiError ? error.status : 0;
  return status === 404 || status === 409 ? "older" : status === 503 ? "app-closed" : "no-answer";
}

let encodersListed: Promise<unknown> | undefined;

// Chromium 150 lists the computer's video encoders inside the first `new RTCPeerConnection()` and stops the page meanwhile,
// 3-4 s on a laptop with two graphics cards. This lists them without stopping the page. Plain http pages have no VideoEncoder.
async function listEncoders() {
  if (!("VideoEncoder" in globalThis)) return;
  await (encodersListed ??= VideoEncoder.isConfigSupported({ codec: "avc1.42001f", hardwareAcceleration: "prefer-hardware", width: 1280, height: 720 }));
}

function createDeviceScreen(deviceId: string): DeviceScreen {
  let state = FRESH;
  let path: ScreenPath | null = null;
  let connection: { close(): void; tell(message: ViewerMessage): void } | null = null;
  let watchOnceOpen = false;
  let opening = false;
  let takingControl: ReturnType<typeof setTimeout> | undefined;
  let lastStopHeard: Promise<unknown> = Promise.resolve();
  let showing = 0;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let lookingAgain: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const set = (change: Partial<DeviceScreenState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };
  const ask = <T>(action: string, body: object = {}) => api<T>(`/api/screens/${deviceId}/${action}`, { method: "POST", body: JSON.stringify(body) });

  const takeDisplays = (displays: DeviceDisplay[]) => set({ displays, display: displays.some((one) => one.id === state.display) ? state.display : displays[0]?.id ?? null });
  const loadStill = async (display: string | null) => {
    if (!display || !showing) return;
    const { image } = await ask<ScreenStill>("still", { display }).catch(() => ({ image: null }));
    if (state.access !== "ready") return;
    const { [display]: _, ...others } = state.stills;
    set({ stills: image ? { ...others, [display]: image } : others });
  };

  async function open({ withStill }: { withStill: boolean }) {
    clearTimeout(lookingAgain);
    if (opening) return;
    opening = true;
    try {
      const opened = await ask<ScreenOpened>("open");
      path = opened.path;
      set({ access: opened.state });
      if (opened.state === "ready") {
        takeDisplays(opened.displays);
        void listEncoders();
        if (withStill) void loadStill(state.display);
      } else set({ stills: {} });
    } catch (error) {
      set({ access: problemOf(error), stills: {} });
    }
    opening = false;
    if (watchOnceOpen) {
      watchOnceOpen = false;
      if (state.access === "ready" && state.display) startWatching(state.display, path!);
      else set({ watching: false });
    }
    if (showing && state.access !== "ready") lookingAgain = setTimeout(() => void open({ withStill: true }), LOOK_AGAIN_MS);
  }

  function startWatching(display: string, along: ScreenPath) {
    clearTimeout(takingControl);
    connection?.close();
    const waiting = connection = { close() {}, tell() {} };
    set({ ...AT_REST, watching: true, ended: null });
    void listEncoders().then(() => { if (connection === waiting) void connect(display, along); });
  }

  function end(reason: ScreenEnd | null) {
    clearTimeout(takingControl);
    connection?.close();
    connection = null;
    watchOnceOpen = false;
    set({ ...AT_REST, ended: reason });
    if (showing && reason) void open({ withStill: reason !== "stopped-there" && reason !== "replaced" });
  }

  async function connect(display: string, along: ScreenPath) {
    const id = randomUuid();
    const pc = new RTCPeerConnection();
    const channel = pc.createDataChannel("control");
    const tell = (message: ViewerMessage) => { if (channel.readyState === "open") channel.send(JSON.stringify(message)); };
    let heardAt = performance.now() + CONNECT_WITHIN_MS - SILENT_MS;
    const pinging = setInterval(() => {
      if (performance.now() - heardAt > SILENT_MS) return ended("lost");
      tell({ ping: true });
    }, PING_MS);
    let asked = false;
    const own = {
      tell,
      close() {
        clearInterval(pinging);
        window.removeEventListener("pagehide", own.close);
        if (channel.readyState === "open") tell({ stop: true });
        else if (asked) lastStopHeard = ask("stop", { id }).catch(() => {});
        pc.close();
      },
    };
    const ended = (reason: ScreenEnd) => { if (connection === own) end(reason); };
    connection = own;
    window.addEventListener("pagehide", own.close);

    channel.addEventListener("message", ({ data }) => {
      heardAt = performance.now();
      const message = JSON.parse(data as string) as WatchedMessage;
      if (connection !== own) return;
      if ("ended" in message) ended(message.ended);
      else if ("control" in message) controlIs(message.control === "on", message.because);
      else if ("refused" in message) set({ refused: message.refused });
      else if ("displays" in message) takeDisplays(message.displays);
    });
    channel.addEventListener("open", () => { if (state.control === "starting") tell({ control: true }); });
    channel.addEventListener("close", () => ended("lost"));
    pc.addEventListener("connectionstatechange", () => { if (pc.connectionState === "failed") ended("lost"); });
    pc.addEventListener("track", ({ receiver, track }) => {
      receiver.jitterBufferTarget = 0;
      if (connection === own) set({ stream: new MediaStream([track]) });
    });
    try {
      const video = pc.addTransceiver("video", { direction: "recvonly" });
      video.setCodecPreferences(RTCRtpReceiver.getCapabilities("video")!.codecs.filter((codec) => /\/(H264|rtx)$/i.test(codec.mimeType)));
      await pc.setLocalDescription();
      await candidatesGathered(pc);
      await lastStopHeard;
      if (connection !== own) return;
      asked = true;
      const { answer } = await ask<ScreenWatching>("watch", { id, display, offer: keepUdpCandidatesFrom(pc.localDescription!.sdp, along.viewer) });
      if (connection !== own) return;
      await pc.setRemoteDescription({ type: "answer", sdp: keepUdpCandidatesFrom(answer, along.watched) });
      // Chromium 150 hides the peer's address when its check arrives before this answer, so the watched side checks both.
      watchForOtherPath(pc, { own: along.viewer }, () => ended("path"));
    } catch (error) {
      console.warn("[screens]", error);
      ended("failed");
    }
  }

  function controlIs(on: boolean, because: DeviceScreenState["controlLost"] = null) {
    if (on && state.control === "no") return connection?.tell({ control: false });
    if (!on && state.control === "no") return;
    clearTimeout(takingControl);
    set({ control: on ? "yes" : "no", controlLost: because, refused: null });
  }

  return {
    read: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    retain() {
      showing += 1;
      clearTimeout(leaving);
      if (showing === 1 && !connection) void open({ withStill: true });
      return () => {
        showing -= 1;
        if (showing) return;
        clearTimeout(lookingAgain);
        leaving = setTimeout(() => {
          end(null);
          set({ access: "opening", stills: {} });
        }, LIVE_LINGER_MS);
      };
    },
    choose(display) {
      if (display === state.display) return;
      set({ display });
      void loadStill(display);
      if (connection) this.watch();
    },
    watch() {
      if (state.access === "ready" && state.display && path) return startWatching(state.display, path);
      watchOnceOpen = true;
      set({ watching: true, ended: null });
    },
    stop: () => end(null),
    control(on) {
      if (on !== (state.control === "no") || (on && !state.watching)) return;
      clearTimeout(takingControl);
      set({ control: on ? "starting" : "no", controlLost: null, refused: null });
      connection?.tell({ control: on });
      if (on) takingControl = setTimeout(() => {
        connection?.tell({ control: false });
        controlIs(false, "failed");
      }, CONTROL_WITHIN_MS);
    },
    act: (input) => connection?.tell({ input }),
  };
}

const screens = new Map<string, DeviceScreen>();

export function deviceScreen(deviceId: string): DeviceScreen {
  let screen = screens.get(deviceId);
  if (!screen) screens.set(deviceId, screen = createDeviceScreen(deviceId));
  return screen;
}

export function closeDeviceScreen(deviceId: string) {
  screens.get(deviceId)?.stop();
  screens.delete(deviceId);
}
