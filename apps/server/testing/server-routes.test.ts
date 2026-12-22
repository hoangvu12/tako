import { describe, expect, it } from "vite-plus/test";

import { prefixesWithoutRoutes, routesIn, unreadableMethodChecks } from "./server-routes.ts";

const GET = `if (method === "GET" && path === "/api/fixture") return list();\n`;
const source = (check: string) => [{ file: "routes/fixture.ts", text: `${GET}if (${check} && path === "/api/fixture") return change();\n` }];

describe("the scan of the server's routes", () => {
  it.each([
    `method === 'PATCH'`, `"PATCH" === method`, "ctx.method === `PATCH`", `req.method == "PATCH"`, `["PATCH"].includes(method)`, `method === (busy ? "PATCH" : "GET")`,
  ])("finds a second method on a path it already knows, written as %s", (check) => {
    expect(routesIn(source(check))[0]!.methods).toEqual(["GET", "PATCH"]);
    expect(unreadableMethodChecks(source(check))).toEqual([]);
  });

  it.each([
    `method.startsWith("PA")`, `/^PATCH$/.exec(method)`, `method === CHANGE`, `CHANGES.includes(method)`, `is(method, "PATCH", path)`, `isChange(method)`, `method > "GET"`, `method[1] === "A"`,
  ])("reports where a method is checked in a way it cannot read: %s", (check) => {
    expect(unreadableMethodChecks(source(check))).toEqual([expect.stringMatching(/^routes\/fixture\.ts:2 /)]);
  });

  it("reports a path matched only by its beginning", () => {
    expect(prefixesWithoutRoutes([{ file: "routes/fixture.ts", text: `if (path.startsWith("/api/fixture/")) return path.slice(13);` }])).toEqual(["routes/fixture.ts /api/fixture/"]);
  });
});
