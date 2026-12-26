import { tmpdir } from "node:os";
import { join } from "node:path";
import base from "./vite.config.ts";

// the phone build perf.ts profiles: the production bundle, unminified so React's commits name their components
const port = Number(process.env.TAKO_MOBILE_PORT) || 5320;
export default {
  ...base,
  cacheDir: join(tmpdir(), "tako-perf-vite"),
  build: { ...base.build, outDir: process.env.TAKO_PERF_OUT ?? join(tmpdir(), "tako-perf-build"), minify: false },
  preview: { host: "127.0.0.1", port, strictPort: true, proxy: base.server?.proxy },
};
