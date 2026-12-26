import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

import { forWorker, workerPort } from "./worker-port.ts";

describe("a worker's ports", () => {
  it("never meet another worker's, the port above included, whatever range each picks from", () => {
    const taken = new Map<number, string>();
    for (const worker of ["1", "2", "3", "4", "5", "6", "7", "8", "16"]) {
      for (let picked = 18_800; picked < 19_800; picked++) {
        const base = forWorker(picked, worker);
        for (const port of [base, base + 1]) {
          expect(taken.get(port) ?? worker, `port ${port}`).toBe(worker);
          taken.set(port, worker);
        }
      }
    }
  });

  it("picks from this worker's own", () => {
    for (let i = 0; i < 200; i++) {
      const port = workerPort();
      expect(forWorker(port), "already this worker's").toBe(port);
      expect(port + 1, "below the ports Linux gives to outgoing connections").toBeLessThan(32_768);
    }
  });
});

it("leaves no suite picking a raw random port another worker could pick too", () => {
  const raw = /\d[\d_]{3,5} *\+ *Math\.floor\(Math\.random\(\) *\*/;
  const root = new URL("../../../", import.meta.url);
  const offenders = ["apps/server", "apps/companion", "packages/shared"].flatMap((dir) =>
    (readdirSync(new URL(dir, root), { recursive: true }) as string[])
      .filter((file) => /\.test\.[cm]?ts$/.test(file) && !file.includes("node_modules"))
      .filter((file) => raw.test(readFileSync(new URL(`${dir}/${file}`, root), "utf8")))
      .map((file) => `${dir}/${file}`));
  expect(offenders).toEqual([]);
});
