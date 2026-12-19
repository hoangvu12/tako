// Loaded with --import in isolated fixtures when DUSK_TEST_MEMORY_GATE=1: the memory gate runs on any OS, and this machine's
// memory is what <data dir>/host-memory.json says. Nothing else about the gate changes.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
const dataDir = process.env.DUSK_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME || process.env.DUSK_TEST_MEMORY_GATE !== '1') {
  throw new Error('The memory gate seam requires an explicitly isolated fixture');
}
const file = join(dataDir, 'host-memory.json');
globalThis.__duskTestHostMemory = () => JSON.parse(readFileSync(file, 'utf8'));
const gate = new URL('../engine-memory.ts', import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== gate) return result;
    const source = String(result.source);
    const anchor = /export const engineMemory = new EngineMemory\(\{ enabled: [^\n]*\}\);/;
    if (!anchor.test(source)) throw new Error('Memory gate seam changed');
    return { ...result, source: source.replace(anchor, 'export const engineMemory = new EngineMemory({ enabled: true, read: () => globalThis.__duskTestHostMemory(), groups: () => new Map(), tickMs: 100 });') };
  },
});
