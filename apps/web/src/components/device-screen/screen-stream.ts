import type { DeviceDisplay, ScreenControlRefusal, ScreenEnd, ScreenInput, ScreenOpened, ScreenPath, ScreenStill, ScreenWatching, ViewerMessage, WatchedMessage } from "../../../../../packages/shared/screens";
import { candidatesGathered, keepToPath, onlyFrom } from "../../../../desktop/screens/tailnet-path.mjs";
import { ApiError, api } from "@/state/api";
import { LIVE_LINGER_MS } from "../bot-panel/local-screen-stream";

const PING_MS = 500;
const SILENT_MS = 5_000;
const CONNECT_WITHIN_MS = 15_000;
const LOOK_AGAIN_MS = 5_000;

export type ScreenProblem = "older" | "app-closed" | "no-answer";

export interface DeviceScreenState {
  access: "opening" | "ready" | "locked" | "off" | ScreenProblem;
  displays: DeviceDisplay[];
  display: string | null;
  stills: Record<string, string>;
  watching: "no" | "starting" | "yes";
  stream: MediaStream | null;
  ended: ScreenEnd | null;
  control: "no" | "starting" | "yes";
  controlLost: "person" | "failed" | null;
  refused: ScreenControlRefusal | null;
}

const AT_REST = { watching: "no", stream: null, control: "no", controlLost: null, refused: null } as const;
const FRESH: DeviceScreenState = { ...AT_REST, access: "opening", displays: [], display: null, stills: {}, ended: null };

export interface DeviceScreen {
  read(): DeviceScreenState;
  subscribe(listener: () => void): () => void;
  /** Keeps the screen ready while it shows; the last one to leave stops it after a moment. */
  show(): () => void;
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

function createDeviceScreen(deviceId: string): DeviceScreen {
  let state = FRESH;
  let path: ScreenPath | null = null;
  let connection: { close(): void; tell(message: ViewerMessage): void } | null = null;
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
    if (!display) return;
    const { image } = await ask<ScreenStill>("still", { display }).catch(() => ({ image: null }));
    if (image) set({ stills: { ...state.stills, [display]: image } });
  };

  async function open() {
    clearTimeout(lookingAgain);
    try {
      const opened = await ask<ScreenOpened>("open");
      path = opened.path;
      set({ access: opened.state });
      if (opened.state === "ready") {
        takeDisplays(opened.displays);
        void loadStill(state.display);
      }
    } catch (error) {
      set({ access: problemOf(error) });
    }
    if (showing && state.access !== "ready") lookingAgain = setTimeout(() => void open(), LOOK_AGAIN_MS);
  }

  function end(reason: ScreenEnd | null) {
    connection?.close();
    connection = null;
    set({ ...AT_REST, ended: reason });
    if (showing && reason) void open();
  }

  async function connect(display: string, along: ScreenPath) {
    const pc = new RTCPeerConnection();
    const channel = pc.createDataChannel("control");
    const tell = (message: ViewerMessage) => { if (channel.readyState === "open") channel.send(JSON.stringify(message)); };
    let heardAt = performance.now() + CONNECT_WITHIN_MS - SILENT_MS;
    const pinging = setInterval(() => {
      if (performance.now() - heardAt > SILENT_MS) return ended("lost");
      tell({ ping: true });
    }, PING_MS);
    const own = {
      tell,
      close() {
        clearInterval(pinging);
        window.removeEventListener("pagehide", own.close);
        tell({ stop: true });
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
      else if ("control" in message) set({ control: message.control === "on" ? "yes" : "no", controlLost: message.because ?? null, refused: null });
      else if ("refused" in message) set({ refused: message.refused });
      else if ("displays" in message) takeDisplays(message.displays);
    });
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
      const { answer } = await ask<ScreenWatching>("watch", { display, offer: onlyFrom(pc.localDescription!.sdp, along.viewer) });
      if (connection !== own) return;
      await pc.setRemoteDescription({ type: "answer", sdp: onlyFrom(answer, along.watched) });
      keepToPath(pc, { own: along.viewer, peer: along.watched }, () => ended("path"));
    } catch (error) {
      console.warn("[screens]", error);
      ended("failed");
    }
  }

  return {
    read: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    show() {
      showing += 1;
      clearTimeout(leaving);
      if (showing === 1 && state.watching === "no") void open();
      return () => {
        showing -= 1;
        if (showing) return;
        clearTimeout(lookingAgain);
        leaving = setTimeout(() => end(null), LIVE_LINGER_MS);
      };
    },
    choose(display) {
      if (display === state.display) return;
      set({ display });
      void loadStill(display);
      if (state.watching !== "no") this.watch();
    },
    watch() {
      if (!state.display || !path) return;
      connection?.close();
      connection = null;
      set({ ...AT_REST, watching: "starting", ended: null });
      void connect(state.display, path);
    },
    stop: () => end(null),
    control(on) {
      if (on && state.watching !== "no" && state.control === "no") set({ control: "starting", controlLost: null, refused: null });
      if (!on) set({ control: "no", refused: null });
      connection?.tell({ control: on });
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

/** The person closed the screen for good, so it ends at once. */
export function closeDeviceScreen(deviceId: string) {
  screens.get(deviceId)?.stop();
  screens.delete(deviceId);
}
