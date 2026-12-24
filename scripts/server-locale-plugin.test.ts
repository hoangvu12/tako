import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { describe, expect, it } from "vite-plus/test";

import { serverLinesOnly, serverLocalePlugin } from "./server-locale-plugin.mjs";

const SERVER_LINES = fileURLToPath(new URL("../apps/server/server-line-packs.ts", import.meta.url));

describe("the server's bundle of the language packs", () => {
  it("keeps only the lines the server writes, the names of the places and settings bots tell people, and the labels they search Actions by", () => {
    expect(serverLinesOnly({ "settings.w6.pane.vault": "Vault", "server.reports.sent": "Sent", "chat.pinMessage": "Pin message", "chat.turnStopped": "Stopped", "settings.theme.title": "Theme", "serverish.key": "x" })).toEqual({ "chat.pinMessage": "Pin message", "server.reports.sent": "Sent", "settings.w6.pane.vault": "Vault", "settings.theme.title": "Theme" });
  });

  it("carries every language's server lines and none of the app's screens", async () => {
    const bundled = await build({ entryPoints: [SERVER_LINES], bundle: true, write: false, platform: "node", format: "esm", plugins: [serverLocalePlugin], logLevel: "silent" });
    const code = bundled.outputFiles[0]!.text;
    expect(code).toContain("Wieder verbunden, es geht weiter");
    expect(code).toContain("Reconnected, carrying on");
    expect(code).not.toContain("notice.openFailed");
    expect(code.length).toBeLessThan(1_000_000);
  });
});
