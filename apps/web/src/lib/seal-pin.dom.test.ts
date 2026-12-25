// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { CardSealKey } from "../../../../packages/shared/saved-secrets";
import { setLocale } from "@/lib/i18n";
import { saveServerIdentityIfMissing, sendSealed } from "@/lib/sealed-send";
import { onDevice } from "@/lib/on-device";
import { pairWithCode } from "@/lib/session";
import { api } from "@/state/api";

const SERVER_SEALER: string = "../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };

let sealKey: CardSealKey;
const save = (request = api) => sendSealed("login.update", ["l1"], { password: "fake-pass" }, async (sealed) => sealed!.keyId, request);

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  vi.stubGlobal("location", new URL("https://server.example/"));
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => Response.json(String(input).startsWith("/api/seal-key") ? { sealKey } : {})));
});
afterEach(() => vi.unstubAllGlobals());

it("a page signed in before keeps its server from its next visit, refuses another one, and takes it once paired again", async () => {
  sealKey = createCardSealer().publicKey();
  await saveServerIdentityIfMissing();

  sealKey = createCardSealer().publicKey();
  await expect(save()).rejects.toThrow("link it again");

  expect(await pairWithCode({ code: "ABCD-EFGH-JKLM", label: "Browser" })).toEqual({ ok: true });
  expect(await save()).toBe(sealKey.keyId);
});

it("another of the person's devices keeps its own identity", async () => {
  sealKey = createCardSealer().publicKey();
  await saveServerIdentityIfMissing();
  sealKey = createCardSealer().publicKey();
  expect(await save(onDevice(api, "laptop"))).toBe(sealKey.keyId);
});
