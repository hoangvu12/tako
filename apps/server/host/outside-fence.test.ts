import { describe, expect, it } from "vite-plus/test";

import { outsideRouteRefused } from "./outside-fence.ts";

describe("what a confined turn reaches of Tako's own routes", () => {
  it("refuses what runs or starts something with no person deciding", () => {
    for (const path of ["vm-exec", "fill-login", "computer/select", "phone/claim", "device/mcp", "request-credential", "request-sign-in", "threads/abc/close"]) {
      expect(outsideRouteRefused("POST", `/api/internal/${path}`), path).toBe(true);
    }
  });

  it("refuses a route nobody listed, and a listed path under another method", () => {
    expect(outsideRouteRefused("POST", "/api/internal/brand-new-route")).toBe(true);
    expect(outsideRouteRefused("GET", "/api/internal/coordinate-bots")).toBe(true);
    expect(outsideRouteRefused("DELETE", "/api/internal/memory")).toBe(true);
  });

  it("keeps what finishes the work here, asks a person or carries the lineage", () => {
    expect(outsideRouteRefused("POST", "/api/internal/hook")).toBe(false);
    expect(outsideRouteRefused("GET", "/api/internal/read-file")).toBe(false);
    expect(outsideRouteRefused("POST", "/api/internal/options-card")).toBe(false);
    expect(outsideRouteRefused("POST", "/api/internal/coordinate-bots")).toBe(false);
    expect(outsideRouteRefused("post", "/api/internal/connectors/mcp")).toBe(false);
    expect(outsideRouteRefused("POST", "/api/internal/mcp-http/server-a")).toBe(false);
  });
});
