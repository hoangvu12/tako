import { registerHooks } from 'node:module';
const vpsMock = new URL('./local-vps-mock.mjs', import.meta.url).href;
const stall = process.env.TAKO_TEST_STALL_STATE;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/vps-computer.ts')) return { url: vpsMock, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!stall || !url.endsWith('/turn-watchdog.ts')) return result;
    return { ...result, source: `import { readFileSync as readStall } from 'node:fs';\n` +
      String(result.source).replace('this.opts = opts;', 'this.opts = { ...opts, checkMs: 30 };')
        .replace('at - turn.lastEventAt < silentMs', `at - turn.lastEventAt < (JSON.parse(readStall(${JSON.stringify(stall)}, 'utf8')).thread === turn.threadId ? 100 : silentMs)`) };
  },
});
