// Real settings and store against a disposable fake-engine server.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer, runControlDusk } from "./control-dusk.ts";
import { mountPreview, parkUntilSignal, type MountedPreview } from "./testing/preview-fixture.ts";

const fixture = await launchVerificationServer();
let ui: MountedPreview | undefined;
try {
  for (const name of ["Settings Atlas", "Settings Juniper"]) {
    await runControlDusk(["new-bot", "--name", name, "--url", fixture.info.url]);
  }
  const { bots } = await fetch(`${fixture.info.url}/api/bots`).then((r) => r.json()) as { bots: Array<{ id: string; name: string }> };
  const ids = new Set(bots.map((bot) => bot.id));
  for (const bot of bots) {
    await fetch(`${fixture.info.url}/api/bots/${bot.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ description: `${bot.name} fixture blurb.`, soul: `Original standing instructions for ${bot.name}.` }),
    });
  }
  const atlas = bots.find((bot) => bot.name === "Settings Atlas")!;
  await fetch(`${fixture.info.url}/api/bots/${atlas.id}/skill-template`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "fixture-check", description: "Check fixture settings reliably", warnings: [], source: "fixture:settings", enabled: true,
      text: "---\nname: fixture-check\ndescription: Check fixture settings reliably\n---\nRead the fixture state and summarize it.\n",
    }),
  });

  ui = await mountPreview(fixture, {
    entry: "/apps/web/src/testing/bot-settings.tsx", route: "/__bot-settings.html", title: "Isolated Bot Settings",
    extraRoutes: [{
      // An outside edit of a bot's standing instructions, inside the fixture home only.
      path: /^\/__fixture\/drift\/([\w-]+)$/, method: "POST",
      handler(_req, res, match) {
        const botId = match![1]!;
        res.setHeader("content-type", "application/json");
        if (!ids.has(botId)) { res.writeHead(404).end('{"error":"unknown fixture bot"}'); return; }
        writeFileSync(join(fixture.info.dataDir, "bots", botId, "SOUL.md"), "Outside edit from isolated settings fixture.", { mode: 0o600 });
        res.end('{"ok":true}');
      },
    }],
  });
  console.log(JSON.stringify({ ...fixture.info, previewUrl: ui.previewUrl }));
  await parkUntilSignal();
} finally {
  await ui?.close();
  await fixture.close();
}
