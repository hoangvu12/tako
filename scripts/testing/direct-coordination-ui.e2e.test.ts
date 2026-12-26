import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { startUi, UI_E2E_ENABLED, UI_LAUNCH_MS } from "./launched-ui.ts";


(UI_E2E_ENABLED ? it : it.skip)("coordinates from the real composer and opens the job and its answer from the line that says who replied", async () => {
  const temporary = mkdtempSync(join(tmpdir(), "tako-direct-ui-plan-"));
  const planPath = join(temporary, "plan.json");
  writeFileSync(planPath, "{}");
  const launched = await startUi([], { FAKE_CLAUDE_ROOM_PLAN: planPath });
  const { info, ui, snapshot } = launched;
  try {
    const api = async (path: string, body?: unknown, method = "POST") => {
      const response = await fetch(info.url + path, body === undefined ? {} : {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(result));
      return result;
    };
    const click = async (name: string) => {
      const role = "button";
      const refs = (await ui("snapshot")).refs as Record<string, { role: string; name: string }>;
      const match = Object.entries(refs).find(([, entry]) => entry.role === role && entry.name.endsWith(name));
      expect(match).toBeDefined();
      return ui("click", "--ref", "@" + match![0]);
    };
    const lead = (await api("/api/bots", { name: "Engineer", title: "Implementation", section: "" })).bot;
    const gateFile = join(temporary, "finish-teammate");
    writeFileSync(planPath, JSON.stringify({
      [info.botId]: { steps: [{ arguments: { title: "Check the export", bot_ids: [lead.id], request_key: "review", message: "Check the fixture CSV export" } }], reply: "Assigned", resumeReply: "Engineer checked the fixture CSV export" },
      [lead.id]: { gateFile, reply: "CSV export checked in my separate task" },
    }));
    await ui("flag", "--set", "features.showToolCalls=false");
    await ui("type", "--name", "Message Pepper", "--text", "Please have Engineer check the CSV export and report back");
    await ui("press", "--keys", "Enter");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain("Teammates working");
    const waiting = (await api("/api/bots?messages=0")).bots.find((bot: any) => bot.id === info.botId);
    expect(waiting).toMatchObject({ busy: false, waitingForTeammates: true });
    const controls = (await ui("snapshot")).refs as Record<string, { role: string; name: string }>;
    expect(Object.values(controls).some(control => control.role === "textbox" && control.name === "Message Pepper")).toBe(true);
    await ui("screenshot", "--out", info.logPath + ".teammates-working.png");
    writeFileSync(gateFile, "complete fixture work");
    await ui("wait-settle", "--timeout", "60");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain("Engineer checked the fixture CSV export");
    const screenshot = info.logPath + ".direct-coordination.png";
    await ui("screenshot", "--out", screenshot);
    await click("Engineer replied");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain("CSV export checked in my separate task");
    expect(await snapshot()).toContain("Check the fixture CSV export");
    const evidence = { final: await snapshot(), screenshot };
    writeFileSync(info.logPath + ".direct-coordination.json", JSON.stringify(evidence, null, 2));
    console.log("Direct coordination UI evidence:", info.logPath + ".direct-coordination.json");
  } finally {
    await launched.close();
    await removeTempDir(temporary);
  }
}, UI_LAUNCH_MS + 60_000);
