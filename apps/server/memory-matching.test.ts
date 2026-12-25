import { describe, expect, it } from "vite-plus/test";

import { ownersOwnAsk } from "./memory-trust.ts";

describe("ownersOwnAsk", () => {
  it("is true only when the person's own words started the turn", () => {
    expect(ownersOwnAsk([{ role: "user", kind: "text" }, { role: "bot", kind: "text" }])).toBe(true);
    expect(ownersOwnAsk([{ role: "user", kind: "text", sender: { name: "Asha" } }])).toBe(false);
    expect(ownersOwnAsk([{ role: "user", kind: "text", sender: { id: "session:laptop", name: "Laptop" } }])).toBe(true);
    expect(ownersOwnAsk([{ role: "user", kind: "text", sender: { id: "session:guest", name: "Guest phone", member: true } }])).toBe(false);
    expect(ownersOwnAsk([{ role: "user", kind: "text", peerAsk: true }])).toBe(false);
    expect(ownersOwnAsk([{ role: "bot", kind: "text" }])).toBe(false);
  });
});
