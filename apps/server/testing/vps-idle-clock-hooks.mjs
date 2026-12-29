import { registerHooks } from "node:module";
import { join } from "node:path";

const directory = process.env.TAKO_DATA_DIR;
if (!directory || directory !== process.env.HOME || process.env.TAKO_TEST_VPS_IDLE_CLOCK !== "1") {
  throw new Error("The VPS idle clock requires an explicitly isolated fixture");
}
const lifecycle = new URL("../vps-lifecycle.ts", import.meta.url).href;
const duration = "return policy[`${stage}IdleMinutes`] * 60_000;";
const wake = "Math.min(2_147_483_647, next - Date.now())";
const reached = join(directory, "vps-idle-stage");
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== lifecycle) return result;
    const source = String(result.source);
    if (source.split(duration).length !== 2 || source.split(wake).length !== 2) throw new Error("VPS lifecycle clock seam changed");
    return { ...result, source: `import { existsSync as isClockHeld, readFileSync as readReachedStage } from "node:fs";\n` + source
      .replace(duration, `if (policy[\`\${stage}IdleMinutes\`] === 0) return 0;
  const isReached = !isClockHeld(${JSON.stringify(reached)}) || stages.indexOf(stage) <= stages.indexOf(readReachedStage(${JSON.stringify(reached)}, "utf8"));
  return isReached ? ({browser:750,screen:1500,computer:3000})[stage] : Number.MAX_SAFE_INTEGER / 2;`)
      .replace(wake, `Math.min(isClockHeld(${JSON.stringify(reached)}) ? 50 : 2_147_483_647, next - Date.now())`) };
  },
});
