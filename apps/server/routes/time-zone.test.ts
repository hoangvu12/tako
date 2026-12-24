import { expect, it } from "vite-plus/test";

import { createTimeZoneRoutes } from "./time-zone.ts";

async function put(body: unknown) {
  const used: string[] = [];
  let status = 0;
  await createTimeZoneRoutes({ ownerActiveIn: (zone) => { used.push(zone); } })({
    req: {} as never, res: {} as never, url: new URL("http://x/api/time-zone"), path: "/api/time-zone", method: "PUT", auth: { kind: "loopback", scopes: ["admin", "client"] },
    json: ((_res: unknown, code: number) => { status = code; }) as never, readBody: (async () => body) as never,
  });
  return { status, used };
}

it("takes the zone the owner's phone is in, and refuses an offset or an abbreviation", async () => {
  expect(await put({ timeZone: "Asia/Ho_Chi_Minh" })).toEqual({ status: 200, used: ["Asia/Ho_Chi_Minh"] });
  for (const timeZone of ["+07:00", "IST", 420, undefined]) expect(await put({ timeZone })).toEqual({ status: 400, used: [] });
});
