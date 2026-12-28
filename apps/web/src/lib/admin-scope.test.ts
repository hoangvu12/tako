import { beforeEach, expect, it, vi } from "vite-plus/test";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (importOriginal) => ({ ...await importOriginal<typeof import("@/state/store")>(), api }));

const refusal = () => Object.assign(new Error("forbidden: this session lacks the admin scope"), { status: 403 });

beforeEach(() => {
  vi.resetModules();
  api.mockReset();
});

it("answers a refused route's later reads without asking, and leaves other routes alone", async () => {
  const { unlessRefused } = await import("./admin-scope");
  const request = vi.fn().mockRejectedValue(refusal());
  expect(await unlessRefused("/api/instances", request, null)).toBeNull();
  expect(await unlessRefused("/api/instances", request, null)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(await unlessRefused("/api/voice/call", async () => ({ call: null }), null)).toEqual({ call: null });
  await expect(unlessRefused("/api/voice/call", async () => { throw new Error("offline"); }, null)).rejects.toThrow("offline");
});
