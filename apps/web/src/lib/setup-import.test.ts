import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("@/state/store", () => ({ api: vi.fn() }));
import type { SetupDetection } from "../../../../packages/shared/setup-import";
import { detectSetupWithin, localSetupImport, type SetupImportClient } from "./setup-import";

const FOUND: SetupDetection = { memory: [{ source: "claudeCode", files: 1, notes: 2 }] };

function client(detect: SetupImportClient["detect"]): SetupImportClient {
  return { detect, apply: vi.fn() };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("looking for another AI tool's setup without holding up the welcome flow", () => {
  it("answers what was found in time", async () => {
    expect(await detectSetupWithin(client(async () => FOUND)).found).toEqual(FOUND);
  });

  it("settles to nothing for an empty, failed or malformed answer", async () => {
    for (const answer of [
      async () => ({}),
      async () => ({ tools: [{ name: "notion", source: "cursor" }] }) as SetupDetection,
      async () => { throw new Error("403"); },
      async () => "pdf" as unknown as SetupDetection,
      async () => null as unknown as SetupDetection,
    ]) {
      expect(await detectSetupWithin(client(answer)).found).toBeNull();
    }
  });

  it("gives up at the time box and stops the request", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const look = detectSetupWithin(client((given) => {
      signal = given;
      return new Promise(() => {});
    }), 2_000);
    let settled = false;
    void look.found.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await look.found).toBeNull();
    expect(signal?.aborted).toBe(true);
  });

  it("stops the request when the flow closes first", () => {
    let signal: AbortSignal | undefined;
    const look = detectSetupWithin(client((given) => {
      signal = given;
      return new Promise(() => {});
    }));
    look.cancel();
    expect(signal?.aborted).toBe(true);
  });

  it("looks only from the desktop app's own window on its own server", () => {
    vi.stubGlobal("window", { duskDesktop: { remoteClient: { active: false } } });
    expect(localSetupImport()).toBe(true);
    vi.stubGlobal("window", { duskDesktop: { remoteClient: { active: true } } });
    expect(localSetupImport()).toBe(false);
    // A server page the desktop app opened gets a bridge without remoteClient, like a browser.
    vi.stubGlobal("window", { duskDesktop: {} });
    expect(localSetupImport()).toBe(false);
    vi.stubGlobal("window", {});
    expect(localSetupImport()).toBe(false);
  });
});
