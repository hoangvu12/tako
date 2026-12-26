import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { cameraPermission, distinctCodes, scannerCamera, type ScanDriver } from "../../../mobile/src/native-platform";
import { qrPhoto } from "../testing/qr-photo";
import { webPlatform } from "./platform";

let inView = qrPhoto(null);
const canvas = { width: 0, height: 0, getContext: () => ({ canvas, drawImage() {}, getImageData: () => inView }) };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  inView = qrPhoto(null);
});

describe("camera permission mapping", () => {
  it.each([
    ["granted", "granted"],
    ["limited", "granted"],
    ["denied", "denied"],
    ["prompt", "prompt"],
    ["prompt-with-rationale", "prompt"],
    ["unknown", "prompt"],
  ])("maps %s to %s", (input, expected) => {
    expect(cameraPermission(input)).toBe(expected);
  });
});

describe("distinct scan delivery", () => {
  it("delivers each value once, including after other values appear", () => {
    const onCode = vi.fn();
    const deliver = distinctCodes(onCode);
    for (const code of [undefined, "first", "first", "second", "first", "second"]) deliver(code);
    expect(onCode.mock.calls).toEqual([["first"], ["second"]]);
  });

  it("keeps sessions independent and marks a value before calling back", () => {
    const onCode = vi.fn((code: string) => first(code));
    const first = distinctCodes(onCode);
    first("pair");
    distinctCodes(onCode)("pair");
    expect(onCode).toHaveBeenCalledTimes(2);
  });
});

function webCamera(torch = false) {
  const track = { stop: vi.fn(), getCapabilities: () => ({ torch }), applyConstraints: vi.fn().mockResolvedValue(undefined) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  const query = vi.fn().mockResolvedValue({ state: "prompt" });
  const readText = vi.fn().mockResolvedValue("pair-code");
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia }, permissions: { query }, clipboard: { readText } });
  vi.stubGlobal("document", { createElement: () => canvas });
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  }));
  const cancel = vi.fn((id: number) => frames.delete(id));
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const element = { muted: false, playsInline: false, autoplay: false, srcObject: null, readyState: 2, videoWidth: inView.width, videoHeight: inView.height, play: vi.fn().mockResolvedValue(undefined), pause: vi.fn() };
  const video = element as unknown as HTMLVideoElement;
  return {
    platform: webPlatform(), track, stream, getUserMedia, query, readText, element, video, cancel, frames,
    async frame(time: number) {
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, callback] of pending) callback(time);
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
  };
}

describe("web camera", () => {
  it("is absent without media capture", () => {
    vi.stubGlobal("navigator", {});
    expect(webPlatform().camera).toBeUndefined();
  });

  it.each(["granted", "denied", "prompt"])("reads %s permission", async (state) => {
    const { platform, query } = webCamera();
    query.mockResolvedValue({ state });
    expect(await platform.camera!.permission()).toBe(state);
    expect(query).toHaveBeenCalledWith({ name: "camera" });
  });

  it("treats unavailable or rejected permission queries as prompt", async () => {
    const { platform, query } = webCamera();
    query.mockRejectedValue(new TypeError("unsupported permission"));
    expect(await platform.camera!.permission()).toBe("prompt");
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn() } });
    expect(await platform.camera!.permission()).toBe("prompt");
  });

  it("requests the environment camera and immediately releases permission-probe tracks", async () => {
    const { platform, track, getUserMedia } = webCamera();
    expect(await platform.camera!.request()).toBe("granted");
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: "environment" } });
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it.each(["NotAllowedError", "NotFoundError"])("maps %s requests to denied", async (name) => {
    const { platform, getUserMedia } = webCamera();
    getUserMedia.mockRejectedValue(new DOMException("camera unavailable", name));
    expect(await platform.camera!.request()).toBe("denied");
  });

  it("plays the camera into the page's video, reads it at most every 150 ms, delivers each code once, and lets go of the camera", async () => {
    const { platform, video, element, stream, track, frame, frames } = webCamera();
    const onCode = vi.fn();
    const session = await platform.camera!.start({ video, onCode });
    expect(element).toMatchObject({ muted: true, playsInline: true, autoplay: true, srcObject: stream });
    inView = qrPhoto("first");
    await frame(0);
    inView = qrPhoto("second");
    await frame(149);
    expect(onCode.mock.calls).toEqual([["first"]]);
    await frame(150);
    inView = qrPhoto("first");
    await frame(300);
    inView = qrPhoto(null);
    await frame(450);
    expect(onCode.mock.calls).toEqual([["first"], ["second"]]);
    await Promise.all([session.stop(), session.stop()]);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(element.pause).toHaveBeenCalledOnce();
    expect(element.srcObject).toBeNull();
    expect(frames.size).toBe(0);
  });

  it("sets a supported torch and ignores changes after stop", async () => {
    const { platform, video, track } = webCamera(true);
    const session = await platform.camera!.start({ video, onCode: vi.fn() });
    await session.torch!.set(true);
    await session.torch!.set(false);
    expect(track.applyConstraints.mock.calls).toEqual([[{ advanced: [{ torch: true }] }], [{ advanced: [{ torch: false }] }]]);
    await session.stop();
    await session.torch!.set(true);
    expect(track.applyConstraints).toHaveBeenCalledTimes(2);
  });

  it("releases tracks and detaches if playback fails", async () => {
    const { platform, video, element, track } = webCamera();
    element.play.mockRejectedValue(new Error("playback failed"));
    await expect(platform.camera!.start({ video, onCode: vi.fn() })).rejects.toThrow("playback failed");
    expect(track.stop).toHaveBeenCalledOnce();
    expect(element.srcObject).toBeNull();
  });

  it("requires a video before acquiring camera tracks", async () => {
    const { platform, getUserMedia } = webCamera();
    await expect(platform.camera!.start({ onCode: vi.fn() })).rejects.toThrow("video-required");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("reads the clipboard and returns null when unavailable or refused", async () => {
    const { platform, readText } = webCamera();
    expect(await platform.readClipboard!()).toBe("pair-code");
    readText.mockRejectedValue(new Error("clipboard denied"));
    expect(await platform.readClipboard!()).toBeNull();
    vi.stubGlobal("navigator", {});
    expect(await platform.readClipboard!()).toBeNull();
  });
});

describe("native scanner session", () => {
  function driver(overrides: Partial<ScanDriver> = {}) {
    let code: (text: string | undefined) => void = () => {};
    const remove = vi.fn().mockResolvedValue(undefined);
    const fake: ScanDriver = {
      permission: vi.fn().mockResolvedValue("granted"),
      request: vi.fn().mockResolvedValue("denied"),
      openSettings: vi.fn().mockResolvedValue(undefined),
      listen: vi.fn(async (onCode) => { code = onCode; return [{ remove }]; }),
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn().mockResolvedValue(undefined),
      torchAvailable: vi.fn().mockResolvedValue(true),
      torch: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
    return { fake, remove, read: (text: string) => code(text) };
  }

  it("hands each code over once, and stopping turns the torch off and the page opaque again", async () => {
    const { fake, remove, read } = driver();
    const scanning = vi.fn();
    const onCode = vi.fn();
    const camera = scannerCamera(fake, scanning);
    expect(await camera.permission()).toBe("granted");
    expect(await camera.request()).toBe("denied");
    const session = await camera.start({ onCode });
    expect(scanning).toHaveBeenLastCalledWith(true);
    read("tako://pair?m=1"); read("tako://pair?m=1");
    expect(onCode).toHaveBeenCalledOnce();
    await session.torch!.set(true);
    await session.stop();
    await session.stop();
    expect(fake.torch).toHaveBeenLastCalledWith(false);
    expect(fake.stop).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    expect(scanning).toHaveBeenLastCalledWith(false);
    read("late");
    expect(onCode).toHaveBeenCalledOnce();
  });

  it("a scanner the system draws full screen gets the page's words, hands back its buttons, and pauses while a code is redeemed", async () => {
    let action: ((key: string) => void) | undefined;
    const busy = vi.fn().mockResolvedValue(undefined);
    const { fake } = driver({
      start: vi.fn().mockResolvedValue({ fullScreen: true }),
      listen: vi.fn(async (_code, onAction) => { action = onAction; return [{ remove: vi.fn().mockResolvedValue(undefined) }]; }),
      busy,
    });
    const scanning = vi.fn();
    const onAction = vi.fn();
    const overlay = { title: "Scan", hint: "Point at the code", close: "Close", torch: "Torch", actions: [{ key: "code", title: "Enter code", icon: "keyboard" }] };
    const session = await scannerCamera(fake, scanning).start({ onCode: vi.fn(), overlay, onAction });
    expect(fake.start).toHaveBeenCalledWith(overlay);
    expect(session.fullScreen).toBe(true);
    expect(session.torch).toBeUndefined();
    expect(fake.torchAvailable).not.toHaveBeenCalled();
    expect(scanning).toHaveBeenLastCalledWith(false);
    action?.("code");
    expect(onAction).toHaveBeenCalledWith("code");
    session.busy?.(true, "Linking");
    expect(busy).toHaveBeenCalledWith(true, "Linking");
    await session.stop();
    action?.("close");
    expect(onAction).toHaveBeenCalledOnce();
  });

  it("a camera that will not start leaves nothing running", async () => {
    const { fake } = driver({ start: vi.fn().mockRejectedValue(new Error("this device has no camera to scan with")) });
    const scanning = vi.fn();
    await expect(scannerCamera(fake, scanning).start({ onCode: vi.fn() })).rejects.toThrow("no camera");
    expect(fake.stop).toHaveBeenCalledOnce();
    expect(scanning).toHaveBeenLastCalledWith(false);
  });
});
