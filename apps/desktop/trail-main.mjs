import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { diagnosticsFileName } from "./diagnostics.mjs";
import { TRAIL_DAYS, TRAIL_EXPORT_PREVIEW, readTrail, scrubForExport, trail, trailError, trailFrom } from "./trail.mjs";

const RENDERER_PER_MINUTE = 3000;
const OWN_PLACE = /apps[\\/]desktop[\\/][^\s)]+/;
const ownPlaceOf = (error) => OWN_PLACE.exec(error?.stack ?? "")?.[0];

export async function exportTrailText(dir, { now = Date.now(), home = os.homedir(), salt = randomBytes(8).toString("hex") } = {}) {
  const events = await readTrail(dir, { sinceMs: now - TRAIL_DAYS * 24 * 60 * 60 * 1000 });
  const lines = [JSON.stringify({ ts: new Date(now).toISOString(), ev: "export.header", about: TRAIL_EXPORT_PREVIEW, events: events.length, days: TRAIL_DAYS })];
  for (const event of events) {
    const clean = scrubForExport(event, { home, salt });
    if (clean) lines.push(JSON.stringify(clean));
  }
  return { text: `${lines.join("\n")}\n`, count: events.length };
}

export function installTrailMain({ ipcMain, app, dialog, shell, powerMonitor, logDir, writer, report, accept }) {
  let windowStart = 0, inWindow = 0;
  ipcMain.on("trail:write", (event, batch) => {
    try {
      if (!accept(event) || !Array.isArray(batch)) return;
      const now = Date.now();
      if (now - windowStart > 60_000) { windowStart = now; inWindow = 0; }
      if (inWindow > RENDERER_PER_MINUTE) return;
      inWindow += batch.length;
      trailFrom("renderer", batch);
    } catch {}
  });

  async function saveLogs(owner) {
    trail("export.start");
    try {
      await writer.flush();
      const { text, count } = await exportTrailText(logDir);
      const chosen = await dialog.showSaveDialog(owner, {
        title: "Save logs",
        defaultPath: path.join(app.getPath("downloads"), diagnosticsFileName()),
        filters: [{ name: "Text", extensions: ["txt"] }],
      });
      if (chosen.canceled || !chosen.filePath) return null;
      await writePrivate(chosen.filePath, await report(text));
      trail("export.saved", { events: count });
      shell.showItemInFolder(chosen.filePath);
      return chosen.filePath;
    } catch (error) {
      trailError("export.failed", error);
      throw new Error("The logs could not be saved. Try another folder.");
    }
  }

  for (const name of ["suspend", "resume", "lock-screen", "unlock-screen", "on-ac", "on-battery", "shutdown"]) {
    try { powerMonitor?.on?.(name, () => trail(`power.${name}`)); } catch {}
  }
  app.on("will-quit", () => { trail("app.quit"); writer.flushSync(); });
  // a monitor only: it does not handle the error
  process.on("uncaughtExceptionMonitor", (error) => { trailError("main.uncaught", error, { at: ownPlaceOf(error) }); writer.flushSync(); });
  process.on("unhandledRejection", (error) => { trailError("main.unhandled-rejection", error, { at: ownPlaceOf(error) }); console.error(error); });
  app.on("render-process-gone", (_event, _contents, details) => trail("renderer.gone", { reason: details?.reason, exitCode: details?.exitCode }));
  app.on("child-process-gone", (_event, details) => trail("child.gone", { type: details?.type, reason: details?.reason, exitCode: details?.exitCode, service: details?.serviceName }));

  return { saveLogs };
}

async function writePrivate(file, text) {
  if (process.platform === "win32") { await fs.promises.writeFile(file, text, { mode: 0o600 }); return; }
  const handle = await fs.promises.open(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_NOFOLLOW, 0o600);
  try { await handle.chmod(0o600); await handle.writeFile(text, "utf8"); } finally { await handle.close(); }
}
