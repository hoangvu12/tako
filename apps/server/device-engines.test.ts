import { expect, it } from "vite-plus/test";

import { enginesOn } from "./device-engines.ts";

const answering = (status: number, body: unknown) => ({ call: async () => ({ status, type: "application/json", body: Buffer.from(JSON.stringify(body)).toString("base64") }) }) as unknown as Parameters<typeof enginesOn>[0];

it("fails when the other device can't list its engines, instead of saying it has none", async () => {
  await expect(enginesOn(answering(500, { error: "starting" }), "d2")).rejects.toThrow("it answered 500");
  expect(await enginesOn(answering(200, { engines: [{ id: "claude" }] }), "d2")).toEqual([{ id: "claude" }]);
});
