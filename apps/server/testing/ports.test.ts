import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { expect, it } from "vite-plus/test";
import { freePortBlock } from "./ports.ts";

const someFreePort = () => new Promise<number>((resolve) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as { port: number };
    probe.close(() => resolve(port));
  });
});

it("never hands the same free port to two callers probing at once", async () => {
  const port = await someFreePort();
  // a span of one leaves both callers a single candidate, so only the hand-out record can keep them apart
  const results = await Promise.allSettled([freePortBlock([0], port, 1), freePortBlock([0], port, 1)]);
  const given = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  expect(given).toEqual([port]);
});

it("never hands the same free port to two test runs on one machine", async () => {
  const port = await someFreePort();
  const asks = `import(${JSON.stringify(new URL("./ports.ts", import.meta.url).href)}).then(({ freePortBlock }) => freePortBlock([0], ${port}, 1)).then(console.log, () => {})`;
  const aRun = () => promisify(execFile)(process.execPath, ["--experimental-strip-types", "--no-warnings", "-e", asks]);
  const given = (await Promise.all([aRun(), aRun()])).map(({ stdout }) => stdout.trim()).filter(Boolean);
  expect(given).toEqual([String(port)]);
});
