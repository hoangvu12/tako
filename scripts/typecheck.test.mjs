import { describe, expect, it } from "vite-plus/test";
import { HEAP_MB, MEMORY_FOR_TWO_MB, SIDE_BY_SIDE, nodeOptionsFor, typecheck } from "./typecheck.mjs";

describe("the typecheck runner", () => {
  it("gives tsc the heap the server project needs", () => {
    expect(nodeOptionsFor("")).toBe(`--max-old-space-size=${HEAP_MB}`);
    expect(nodeOptionsFor("--inspect")).toBe(`--max-old-space-size=${HEAP_MB} --inspect`);
  });

  it("keeps a bigger heap the caller asked for", () => {
    expect(nodeOptionsFor("--max-old-space-size=8192")).toBe("--max-old-space-size=8192");
    expect(nodeOptionsFor("--max-old-space-size=8192 --inspect")).toBe("--max-old-space-size=8192 --inspect");
  });

  it("runs every pass with that heap", async () => {
    const spawned = [];
    const status = await typecheck({ env: {}, run: async (file, args, options) => (spawned.push({ file, args, options }), 0) });
    expect(status).toBe(0);
    const passes = spawned.map((call) => call.args.slice(1));
    expect(passes).toHaveLength(SIDE_BY_SIDE.flat().length);
    expect(passes).toEqual(expect.arrayContaining(SIDE_BY_SIDE.flat()));
    expect(spawned.every((call) => call.options.env.NODE_OPTIONS === `--max-old-space-size=${HEAP_MB}`)).toBe(true);
    expect(spawned.every((call) => call.args[0].endsWith(`bin${process.platform === "win32" ? "\\" : "/"}tsc`))).toBe(true);
  });

  it.each([[8_000, 1], [MEMORY_FOR_TWO_MB, 2]])("on a machine with %i MB runs at most %i at once", async (memoryMb, atOnce) => {
    let running = 0, most = 0;
    await typecheck({ env: {}, memoryMb, run: async () => {
      most = Math.max(most, running += 1);
      await Promise.resolve();
      running -= 1;
      return 0;
    } });
    expect(most).toBe(atOnce);
  });

  it.each(SIDE_BY_SIDE.flat().map((pass) => [pass.join(" ")]))("fails with the status of %s when only that fails", async (failing) => {
    expect(await typecheck({ env: {}, run: async (file, args) => (args.slice(1).join(" ") === failing ? 2 : 0) })).toBe(2);
  });
});
