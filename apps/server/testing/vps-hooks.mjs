import { registerHooks } from 'node:module';
const vpsMock = new URL('./local-vps-mock.mjs', import.meta.url).href;
const stall = process.env.TAKO_TEST_STALL_STATE;
function swapped(source, from, to) {
  if (!source.includes(from)) throw new Error(`The VPS fixture no longer finds this code to change: ${from}`);
  return source.replaceAll(from, () => to);
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/vps-computer.ts')) return { url: vpsMock, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!stall || !url.endsWith('/turn-watchdog.ts')) return result;
    return { ...result, source: `import { readFileSync as readStall } from 'node:fs';\n` +
      swapped(swapped(String(result.source), 'this.opts = opts;', 'this.opts = { ...opts, checkMs: 30 };'),
        'at - turn.lastEventAt < silentMs', `at - turn.lastEventAt < (JSON.parse(readStall(${JSON.stringify(stall)}, 'utf8')).thread === turn.threadId ? 100 : silentMs)`) };
  },
});
