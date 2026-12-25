import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const deviceLink = fileURLToPath(new URL("../apps/server/device-link/", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "tailscale-pipe-"));
try {
  cpSync(join(deviceLink, "tailscale-pipe"), work, { recursive: true });
  execFileSync("npx --yes node-gyp@12.1.0 rebuild --target=24.18.0 --arch=x64", { cwd: work, shell: true, stdio: "inherit" });
  copyFileSync(join(work, "build", "Release", "tailscale-pipe.node"), join(deviceLink, "tailscale-pipe.node"));
} finally {
  rmSync(work, { recursive: true, force: true });
}
