import { describe, expect, it, vi } from "vite-plus/test";

import { nudgeModelLists } from "./model-lists-fresh";

describe("nudgeModelLists", () => {
  it("asks in the background, at most once per 30 seconds", async () => {
    const send = vi.fn().mockResolvedValue({ ok: true });
    const t0 = 1_000_000_000;
    nudgeModelLists(send, t0);
    nudgeModelLists(send, t0 + 29_999);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("/api/instances/refresh-models", { method: "POST", body: "{}", background: true });
    nudgeModelLists(send, t0 + 30_000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("never throws when the server is unreachable", async () => {
    const send = vi.fn().mockRejectedValue(new Error("offline"));
    expect(() => nudgeModelLists(send, 2_000_000_000)).not.toThrow();
    await Promise.resolve();
  });
});
