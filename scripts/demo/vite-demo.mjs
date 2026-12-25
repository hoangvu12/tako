// The demo's own Vite dev server: apps/web's vite.config.ts with its /api proxy pointed at the demo harness
// (TAKO_PORT), on its own port and with its own dependency cache, so it never shares state with `pnpm dev` on 5199.
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const port = Number(process.env.TAKO_UI_PORT);
if (!Number.isInteger(port) || !process.env.TAKO_PORT) throw new Error("vite-demo needs TAKO_UI_PORT and TAKO_PORT");

const server = await createServer({
  configFile: fileURLToPath(new URL("../../apps/web/vite.config.ts", import.meta.url)),
  cacheDir: fileURLToPath(new URL("../../node_modules/.vite-demo", import.meta.url)),
  clearScreen: false,
  server: { host: "127.0.0.1", port, strictPort: true, open: false },
});
await server.listen();
console.log(`demo ui on http://127.0.0.1:${port}, api -> 127.0.0.1:${process.env.TAKO_PORT}`);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, () => void server.close().finally(() => process.exit(0)));
}
