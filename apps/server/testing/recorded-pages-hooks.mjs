import { registerHooks } from "node:module";

if (!process.env.TAKO_TEST_RECORDED_PAGES || process.env.TAKO_DATA_DIR !== process.env.HOME) {
  throw new Error("Recorded pages require an explicitly isolated fixture");
}
const seams = [
  ["const resolve = deps.resolve ?? resolveAll;", "const resolve = deps.resolve ?? recordedResolve;"],
  ["const request = deps.request ?? pinnedRequest;", "const request = deps.request ?? recordedRequest;"],
];
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!url.endsWith("/server/link-preview/net.ts")) return result;
    let source = String(result.source);
    for (const [from, to] of seams) {
      if (source.split(from).length !== 2) throw new Error(`Recorded pages seam changed: ${from}`);
      source = source.replace(from, to);
    }
    return { ...result, source: `import { recordedRequest, recordedResolve } from ${JSON.stringify(new URL("./recorded-pages.ts", import.meta.url).href)};\n${source}` };
  },
});
