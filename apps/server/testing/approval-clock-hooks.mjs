import { registerHooks } from 'node:module';
import { join } from 'node:path';
const dataDir = process.env.DUSK_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME || process.env.DUSK_TEST_APPROVAL_CLOCK !== '1') {
  throw new Error('The approval clock requires an explicitly isolated fixture');
}
const marker = join(dataDir, 'expire-approvals');
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!url.endsWith('/server/drivers/claude.ts')) return result;
    const source = String(result.source);
    // The broker's one timer is the only setTimeout in its scope.
    const anchor = 'let closed = false;\n  const drain = () => {';
    if (source.split(anchor).length !== 2) throw new Error('Claude permission broker timer seam changed');
    return { ...result, source: `
      import { existsSync as approvalMarkerExists, readFileSync as readApprovalMarker } from 'node:fs';
      function approvalFixtureTimeout(callback, delay) {
        const timer = setInterval(() => {
          if (!approvalMarkerExists(${JSON.stringify(marker)})) return;
          if (delay > (Number.parseInt(readApprovalMarker(${JSON.stringify(marker)}, 'utf8'), 10) || Infinity) * 60_000) return;
          clearInterval(timer);
          callback();
        }, 25);
        return timer;
      }
    ` + source.replace(anchor, `const setTimeout = approvalFixtureTimeout; ${anchor}`) };
  },
});
