import { registerHooks } from 'node:module';
const dataDir = process.env.TAKO_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME || process.env.TAKO_TEST_LINK_CLOCK !== '1') {
  throw new Error('The link clock requires an explicitly isolated fixture');
}
const seams = [
  ['const REFRESH_MS = 3_000;', 'const REFRESH_MS = 250;'],
  ['const missingClock = () => Date.now();', 'const missingClock = () => Date.now() + minutesAhead(deps.dataDir) * 60_000;'],
];
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!url.endsWith('/server/device-link/link.ts')) return result;
    let source = String(result.source);
    for (const [from, to] of seams) {
      if (source.split(from).length !== 2) throw new Error(`Link clock seam changed: ${from}`);
      source = source.replace(from, to);
    }
    return { ...result, source: `import { minutesAhead } from ${JSON.stringify(new URL('./link-clock.ts', import.meta.url).href)};\n${source}` };
  },
});
