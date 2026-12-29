import { registerHooks } from 'node:module';

const dataDir = process.env.TAKO_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME || process.env.TAKO_TEST_DUE_CLOCK !== '1') {
  throw new Error('The due clock requires an explicitly isolated fixture');
}
const seams = [
  ['clock ??= setInterval(() => { ', 'clock ??= setInterval(() => { if (!isTimeToLook()) return; '],
  ['watcher(); }, DUE_CLOCK_MS);', 'watcher(); }, 1_000);'],
];
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== new URL('../due-timer.ts', import.meta.url).href) return result;
    let source = String(result.source);
    for (const [from, to] of seams) {
      if (source.split(from).length !== 2) throw new Error(`Due clock seam changed: ${from}`);
      source = source.replace(from, to);
    }
    return { ...result, source: `import { isTimeToLook } from ${JSON.stringify(new URL('./due-clock.ts', import.meta.url).href)};\n${source}` };
  },
});
