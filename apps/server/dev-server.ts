import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

process.env.TAKO_DEV_TRUST_LOCAL_BROWSER ??= "1";
const { loadDevNativeClients } = await import("./dev-native-clients.ts");
const nativeClients = loadDevNativeClients();
if (nativeClients) console.log(`[dev] ${nativeClients} own OAuth client values read from the secrets file`);
const parentPort = (process as NodeJS.Process & { parentPort?: { on(event: "message", listener: (event: { data?: { type?: unknown; token?: unknown } }) => void): void } }).parentPort;
const desktopManaged = process.env.TAKO_DESKTOP_PARENT === "1";
let ownerToken: string | null = null;
parentPort?.on("message", ({ data }) => {
  if (data?.type === "tako:desktop-mutation-token" && typeof data.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(data.token)) ownerToken = data.token;
});
await import("./index.ts");

// in a utility child execPath is Electron, which runs a script only as node
const nodeEnv = process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env;

if (process.env.TAKO_NO_TEST_BOTS !== "1") {
  const url = `http://127.0.0.1:${Number(process.env.TAKO_PORT || 8799)}`;
  const script = fileURLToPath(new URL("../../scripts/demo/test-bots.mjs", import.meta.url));
  const seedOnce = async () => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const up = await fetch(`${url}/api/health`).then((response) => response.ok, () => false);
      if (up && (!desktopManaged || ownerToken)) {
        // the capability rides a pipe, never argv or env, which other processes on this computer can read
        const child = spawn(process.execPath, [script, "--first-run", "--url", url, ...(ownerToken ? ["--owner-stdin"] : [])],
          { stdio: [ownerToken ? "pipe" : "ignore", "inherit", "inherit"], env: nodeEnv });
        child.on("error", () => {});
        if (ownerToken) { child.stdin?.on("error", () => {}); child.stdin?.end(`${ownerToken}\n`); }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  };
  void seedOnce();
}
