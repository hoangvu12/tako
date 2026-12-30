import { beforeEach, expect, it } from "vite-plus/test";
import { keychainSecrets } from "./keychain";

let items: Map<string, string>;
const store = {
  get: async (key: string) => items.get(key) ?? null,
  set: async (key: string, value: string) => { items.set(key, value); },
  remove: async (key: string) => { items.delete(key); },
};
const secrets = () => keychainSecrets({ store, prefix: "tako." });

beforeEach(() => { items = new Map(); });

it("a sign-in is found again until it is removed, and a missing one is null", async () => {
  await secrets().set("token.mac", "t");
  expect(await secrets().get("token.mac")).toBe("t");
  await secrets().remove("token.mac");
  expect(await secrets().get("token.mac")).toBeNull();
});

it("a read, a write and a second read asked for at once happen in that order", async () => {
  items.set("tako.token.box", "old");
  const keychain = secrets();
  const [read, , after] = await Promise.all([keychain.get("token.box"), keychain.set("token.box", "new"), keychain.get("token.box")]);
  expect(read).toBe("old");
  expect(after).toBe("new");
});
