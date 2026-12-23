import { describe, expect, it } from "vite-plus/test";

import { addressHere, launcherOf } from "./cloud-connections.ts";

describe("what a connection needs of this computer", () => {
  it("an address only this computer or its network reaches", () => {
    for (const url of ["http://localhost:3845/mcp", "http://127.0.0.1:9/mcp", "http://[::1]:8080/sse", "http://192.168.1.20/mcp", "http://10.0.0.5/mcp",
      "http://172.20.0.2/mcp", "http://100.101.5.9/mcp", "https://box.tail1234.ts.net/mcp", "http://printer.local/mcp", "http://nas/mcp"]) {
      expect(addressHere(url), url).toBe(true);
    }
    expect(addressHere("https://mcp.dodopayments.com/sse")).toBe(false);
    expect(addressHere("https://172.32.0.1/mcp")).toBe(false);
  });

  it("names the program a command-line server starts", () => {
    expect(["npx", "/opt/homebrew/bin/uvx", "C:\\Program Files\\nodejs\\node.EXE", "npx.cmd"].map(launcherOf)).toEqual(["npx", "uvx", "node", "npx"]);
  });
});
