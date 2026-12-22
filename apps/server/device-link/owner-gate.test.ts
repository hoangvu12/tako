import { expect, it } from "vite-plus/test";

import { createOwnerGate } from "./owner-gate.ts";
import type { TailnetNode } from "./tailnet.ts";

const node = (address: string, userId: number): TailnetNode => ({ address, userId, hostName: address, online: true });

it("goes by the list as it is when a lookup finishes, not as it was when the lookup started", async () => {
  let finish = (_user: number) => {};
  const gate = createOwnerGate({ userOf: () => new Promise((resolve) => { finish = resolve; }) });
  await gate.read({ self: node("127.0.0.2", 1), peers: [] });
  const allowed = gate.mayCall("127.0.0.3");
  await gate.read({ self: node("127.0.0.2", 1), peers: [node("127.0.0.3", 2)] });
  finish(1);
  expect(await allowed).toBe(false);
});
