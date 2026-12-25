import { afterEach, describe, expect, it } from "vite-plus/test";

import { generateKeyPairSync } from "node:crypto";

import { createCardSealer } from "./card-seal.ts";
import { sealCardSecret, sealValues, SealTrustError, trustSealKey } from "../web/src/lib/card-seal.ts";
import { pinSealsTo } from "../web/src/lib/seal-pin.ts";

describe("sealing only for a key the server's identity signed", () => {
  it("seals for the server's signed key", async () => {
    const server = createCardSealer();
    const sealed = await sealValues({ password: "fake-pass" }, server.publicKey(), "login.update", ["l1"]);
    expect(await server.openValues(sealed, "login.update", ["l1"], ["password"])).toEqual({ password: "fake-pass" });
  });

  it("refuses another key under the real identity's name, and a key nobody signed", async () => {
    const server = createCardSealer();
    const relay = createCardSealer();
    await expect(sealCardSecret("fake-pass", { ...relay.publicKey(), identity: server.identity() }, { botId: "b", threadId: "t", messageId: "m", requestKey: "r", remember: false })).rejects.toBeInstanceOf(SealTrustError);
    const { keyId, x, y } = relay.publicKey();
    const real = server.publicKey();
    await expect(trustSealKey({ ...real, keyId, x, y })).rejects.toBeInstanceOf(SealTrustError);
    await expect(trustSealKey({ version: 1, keyId, x, y })).rejects.toBeInstanceOf(SealTrustError);
    await expect(trustSealKey({ ...real, signature: relay.publicKey().signature })).rejects.toBeInstanceOf(SealTrustError);
  });

  describe("on a paired device", () => {
    const card = { botId: "b", threadId: "t", messageId: "m", requestKey: "r", remember: false };
    afterEach(() => pinSealsTo(null));

    it("refuses a swapped server's own signed key, and takes the paired server's after a restart", async () => {
      const identity = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
      let saved: string | null = null;
      pinSealsTo({ read: async () => saved, save: async (next) => { saved = next; } });
      await trustSealKey(createCardSealer({ identity }).publicKey());

      const swapped = createCardSealer().publicKey();
      await expect(sealValues({ password: "fake-pass" }, swapped, "login.update", ["l1"])).rejects.toBeInstanceOf(SealTrustError);
      await expect(sealCardSecret("fake-pass", swapped, card)).rejects.toBeInstanceOf(SealTrustError);

      const restarted = createCardSealer({ identity });
      const sealed = await sealValues({ password: "fake-pass" }, restarted.publicKey(), "login.update", ["l1"]);
      expect(await restarted.openValues(sealed, "login.update", ["l1"], ["password"])).toEqual({ password: "fake-pass" });
    });
  });
});
