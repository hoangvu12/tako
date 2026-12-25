import { registerHooks } from 'node:module';
if (!process.env.TAKO_DATA_DIR || process.env.TAKO_TEST_TAILNET_IN_PROCESS !== '1') {
  throw new Error('The in-process tailnet requires an explicitly isolated fixture');
}
const tailnet = new URL('../device-link/tailnet.ts', import.meta.url).href;
const seam = 'function runJson(cli: string, args: string[]): Promise<unknown> {\n';
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== tailnet) return result;
    const source = String(result.source);
    if (source.split(seam).length !== 2) throw new Error('Tailnet seam changed');
    const inProcess = `${seam}  return new Promise((resolve) => resolve(readAnswer(folderOf(cli), process.env.TAKO_DATA_DIR, args) ?? NO_ANSWER)).catch(() => NO_ANSWER);\n`;
    return { ...result, source: `import { dirname as folderOf } from "node:path";\nimport { readAnswer } from ${JSON.stringify(new URL('./fake-tailscale.ts', import.meta.url).href)};\n${source.replace(seam, inProcess)}` };
  },
});
