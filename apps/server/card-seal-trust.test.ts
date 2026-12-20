import { describe, expect, it } from "vite-plus/test";

import { createCardSealer } from "./card-seal.ts";
import { sealCardSecret, sealValues, SealTrustError, trustSealKey } from "../web/src/lib/card-seal.ts";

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
});
