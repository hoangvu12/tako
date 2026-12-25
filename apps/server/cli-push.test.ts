import { expect, it } from "vite-plus/test";

import { runPush } from "./cli-push.ts";

it("says a push test got no answer, and asks to update only a server that has no push test", async () => {
  const said = async (test: () => Promise<{ status: number; body: unknown }>) => {
    const errors: string[] = [];
    const code = await runPush("test", (path) => path === "/api/mobile/devices"
      ? Promise.resolve({ status: 200, body: { devices: [{ name: "Pixel", platform: "android", push: "fcm" }] } }) : test(),
    { log() {}, error: (line) => errors.push(line) });
    return { code, error: errors.join("\n") };
  };
  const unanswered = await said(() => Promise.reject(new Error("The operation was aborted due to timeout")));
  expect(unanswered).toEqual({ code: 1, error: expect.stringContaining("did not answer") });
  expect(unanswered.error).not.toMatch(/too old|update/i);
  expect(await said(async () => ({ status: 404, body: {} }))).toEqual({ code: 1, error: expect.stringContaining("too old") });
});
