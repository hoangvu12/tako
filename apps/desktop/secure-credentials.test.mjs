import { describe, expect, it, vi } from "vite-plus/test";

import { dropRetiredCredentials, readSecureCredentials } from "./secure-credentials.mjs";

const transient = () =>
  new Error("safeStorage.decryptStringAsync is temporarily unavailable. Please try again.");

const deps = (over = {}) => ({
  exists: () => true,
  isAvailable: async () => true,
  readFile: () => Buffer.from("cipher"),
  decrypt: async () => JSON.stringify({ xaiApiKey: "xai_live" }),
  sleep: async () => {},
  ...over,
});

describe("readSecureCredentials", () => {
  it("reports an empty store when no file was ever written", async () => {
    const result = await readSecureCredentials(deps({ exists: () => false }));
    expect(result).toEqual({ status: "empty", credentials: {} });
  });

  it("returns the stored credentials when the store opens", async () => {
    const result = await readSecureCredentials(deps());
    expect(result.status).toBe("ok");
    expect(result.credentials).toEqual({ xaiApiKey: "xai_live" });
  });

  it("tries again when the OS says the store is temporarily unavailable", async () => {
    const decrypt = vi
      .fn()
      .mockRejectedValueOnce(transient())
      .mockRejectedValueOnce(transient())
      .mockResolvedValue(JSON.stringify({ xaiApiKey: "xai_live" }));
    const result = await readSecureCredentials(deps({ decrypt }));
    expect(decrypt).toHaveBeenCalledTimes(3);
    expect(result.status).toBe("ok");
    expect(result.credentials).toEqual({ xaiApiKey: "xai_live" });
  });

  it("waits between attempts instead of hammering the keychain", async () => {
    const slept = [];
    const decrypt = vi.fn().mockRejectedValueOnce(transient()).mockResolvedValue("{}");
    await readSecureCredentials(deps({ decrypt, sleep: async (ms) => slept.push(ms) }));
    expect(slept).toEqual([100]);
  });

  it("says UNAVAILABLE, never empty, when every attempt fails", async () => {
    const decrypt = vi.fn().mockRejectedValue(transient());
    const result = await readSecureCredentials(deps({ decrypt }));
    expect(result.status).toBe("unavailable");
    expect(result.credentials).toEqual({});
    expect(result.error).toMatch(/temporarily unavailable/);
    expect(decrypt.mock.calls.length).toBeGreaterThan(1);
  });

  it("says UNAVAILABLE when the OS store itself is switched off", async () => {
    const result = await readSecureCredentials(deps({ isAvailable: async () => false }));
    expect(result.status).toBe("unavailable");
  });

  it("says UNAVAILABLE for a file it cannot parse, rather than pretending it is empty", async () => {
    const decrypt = vi.fn().mockResolvedValue("not json");
    const result = await readSecureCredentials(deps({ decrypt }));
    expect(result.status).toBe("unavailable");
    expect(decrypt).toHaveBeenCalledTimes(1);
  });

  it("says UNREADABLE when the store works but this file never opens with it, so it can be set aside", async () => {
    const roundTrips = vi.fn().mockResolvedValue(true);
    const wrongKey = await readSecureCredentials(deps({ decrypt: vi.fn().mockRejectedValue(new Error("Error while decrypting the ciphertext")), roundTrips }));
    expect(wrongKey.status).toBe("unreadable");
    expect((await readSecureCredentials(deps({ decrypt: vi.fn().mockResolvedValue("not json"), roundTrips }))).status).toBe("unreadable");
    const decrypt = vi.fn();
    const empty = await readSecureCredentials(deps({ readFile: () => Buffer.alloc(0), decrypt, roundTrips }));
    expect(empty.status).toBe("unreadable");
    expect(decrypt).not.toHaveBeenCalled();
  });

  it("stays UNAVAILABLE when a fresh value does not round-trip either: a denied or locked keychain", async () => {
    const result = await readSecureCredentials(deps({ decrypt: vi.fn().mockRejectedValue(transient()), roundTrips: async () => false }));
    expect(result.status).toBe("unavailable");
    const throws = await readSecureCredentials(deps({ decrypt: vi.fn().mockRejectedValue(transient()), roundTrips: async () => { throw transient(); } }));
    expect(throws.status).toBe("unavailable");
  });
});

describe("dropRetiredCredentials", () => {
  const credentials = {
    composioApiKey: "ak_old", assemblyAiApiKey: "aai_old", jevApiKey: "jev_old", openrouterDeciderKey: "sk-or-old", gatewayDeciderKey: "vck_old", workersAiToken: "cf_old", xaiApiKey: "xai",
  };

  it("saves the store without the retired keys and keeps the others", async () => {
    let stored = credentials;
    const save = async (next) => { stored = next; };
    expect(await dropRetiredCredentials({ credentials, save, log: () => {} })).toEqual({ xaiApiKey: "xai" });
    expect(stored).toEqual({ xaiApiKey: "xai" });
  });

  it("keeps what is loaded when the store refuses the save, so the next start tries again", async () => {
    const save = async () => { throw new Error("keychain locked"); };
    expect(await dropRetiredCredentials({ credentials, save, log: () => {} })).toBe(credentials);
  });
});
