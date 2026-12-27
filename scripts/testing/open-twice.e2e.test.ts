import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { NO_SCROLLBARS, openChromeTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { chromeToUse } from "./open-twice/app.ts";
import { measureWith } from "./open-twice/measure.ts";
import gaps from "./open-twice/open-gaps.json" with { type: "json" };
import { PLACES, type Place } from "./open-twice/places.ts";
import { openEachTwice } from "./open-twice/run.ts";
import { lineOf, problemsOf } from "./open-twice/table.ts";

const SLOW_MS = 1_000;
const KEEPS_OR_FORGETS = `<!doctype html><button id="good">Good</button><button id="bad">Bad</button><button id="timer">Timer</button><button id="out">Out</button><main></main><script>
  const main = document.querySelector("main"), kept = new Map();
  const draw = (id, row) => { main.innerHTML = '<section id="' + id + '-place">' + row + '<button style="display:block">Save</button></section>'; };
  const read = async (id) => kept.get(id) ?? (await fetch("/api/" + id)).text();
  good.onclick = async () => { draw("good", '<p style="height:40px;margin:0">' + (kept.get("good") ?? "") + "</p>"); const words = await read("good"); kept.set("good", words); document.querySelector("#good-place p").textContent = words; };
  bad.onclick = async () => { draw("bad", ""); draw("bad", '<p style="height:40px;margin:0">' + await read("bad") + "</p>"); };
  let asking;
  timer.onclick = () => { draw("timer", ""); void fetch("/api/timer"); asking = setInterval(() => fetch("/api/timer"), 300); };
  out.onclick = () => { clearInterval(asking); main.innerHTML = ""; };
</script>`;

describe.runIf(process.env.TAKO_UI_E2E === "1")("opening a place a second time", () => {
  it("asks the server nothing and moves nothing, in every place that is not an open gap", async () => {
    const fixed = PLACES.filter(({ id }) => !gaps.includes(id));
    const lines = await openEachTwice(fixed, { runs: 2, slowMs: SLOW_MS });
    expect(lines.flatMap((line) => ("failed" in line ? [`${line.name}: ${line.failed}`] : problemsOf(line)))).toEqual([]);
  }, 600_000);

  describe("in a page that keeps one answer and forgets another", () => {
    let server: Server, tab: GalleryTab, home: string;
    const load = () => tab.request("Page.navigate", { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });
    beforeAll(async () => {
      server = createServer((request, response) => {
        response.setHeader("content-type", "text/html");
        response.end(request.url!.startsWith("/api/") ? "An answer" : KEEPS_OR_FORGETS);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      home = mkdtempSync(join(tmpdir(), "tako-open-twice-page-"));
      tab = await openChromeTab(await chromeToUse(), join(home, "chrome"), home, [NO_SCROLLBARS]);
      await load();
    }, 60_000);
    afterAll(async () => {
      await tab?.close();
      server?.close();
      rmSync(home, { recursive: true, force: true });
    });

    it("finds the one that asks again and pushes its button down, and the one that never stops asking", async () => {
      const measure = await measureWith(tab, { slowMs: SLOW_MS });
      const problems = async (id: string) => {
        const place: Place = { id, name: id, ownAddressesStartWith: [`/api/${id}`], reach: [], open: `#${id}`, leave: ["#out"], area: `#${id}-place` };
        return problemsOf(lineOf(place, [await measure.visit(place)]));
      };
      expect(await problems("good")).toEqual([]);
      expect(await problems("bad")).toEqual([
        "bad: the second opening asked GET /api/bad again (1 of 1 runs)",
        'bad: on the first opening button "Save" moved 40 px (1 of 1 runs)',
        'bad: on the second opening button "Save" moved 40 px (1 of 1 runs)',
      ]);
      expect(await problems("timer")).toEqual(["timer: the second opening asked GET /api/timer again (1 of 1 runs)"]);
      await load();
      expect(await problems("good")).toEqual([]);
    }, 60_000);
  });
});
