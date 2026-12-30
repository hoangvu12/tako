import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

import type { GalleryTab } from "./chat-gallery/cdp.ts";

export const NO_HOT_RELOAD_IN_A_PREVIEW = "WebSocket closed without opened.";
export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const WORKER_THE_SCAN_MISSES = "apps/web/src/components/organisms/chat/shiki-worker.ts";

export function collectPageErrors(tab: Pick<GalleryTab, "on">, errors: string[] = []): string[] {
  tab.on((method, params) => {
    const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
    if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
  });
  return errors;
}

export interface PreviewRoute {
  path: string | RegExp;
  method?: string;
  handler: (req: IncomingMessage, res: ServerResponse, match: RegExpExecArray | null) => void | Promise<void>;
}

export interface PreviewOptions {
  entry: string;
  route: string;
  title: string;
  extraRoutes?: PreviewRoute[];
  viewport?: string;
  /** Vite's log level. Its default prints port and dependency notes on stdout,
   * ahead of anything the fixture prints there. */
  logLevel?: "info" | "warn" | "error" | "silent";
  proxyHeaders?: Record<string, string>;
  hmr?: boolean;
}

export interface MountedPreview {
  previewUrl: string;
  close(): Promise<void>;
}

// vite reads port 0 as its default 5173, so parallel previews collided: the OS picks a free port, vite holds it strictly
export const freeLoopbackPort = (): Promise<number> => new Promise((resolve, reject) => {
  const probe = createNetServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => resolve(port));
  });
});

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);

const matchRoute = (route: PreviewRoute, pathname: string, method: string | undefined) => {
  if (route.method !== undefined && route.method !== method) return undefined;
  if (typeof route.path === "string") return route.path === pathname ? { match: null } : undefined;
  const match = route.path.exec(pathname);
  return match ? { match } : undefined;
};

export async function mountPreview(
  fixture: { info: { url: string } },
  options: PreviewOptions,
): Promise<MountedPreview> {
  const { entry, route, title, extraRoutes = [], viewport = "width=device-width, initial-scale=1", logLevel, proxyHeaders } = options;
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="${escapeHtml(viewport)}"><title>${escapeHtml(title)}</title></head><body><div id="root"></div><script type="module" src="${escapeHtml(entry)}"></script></body></html>`;
  const serve = async (port: number) => createServer({
    root: REPO_ROOT,
    // one optimizer per cache: two previews of one entry (a gallery and its first-run copy) start at once, and a second
    // optimizer committing into the first one's deps folder swaps the files under the page it is loading
    cacheDir: join(REPO_ROOT, ".tako-scratch", "vite-previews", createHash("sha256").update(`${entry}\n${route}`).digest("hex").slice(0, 16)),
    optimizeDeps: { entries: [entry.replace(/^\/+/, ""), WORKER_THE_SCAN_MISSES] },
    ...(logLevel ? { logLevel } : {}),
    define: { "import.meta.env.VITE_TAKO_DEV_TOOLS": JSON.stringify("0") },
    // A worktree's node_modules may be a link to another checkout's: its files (the fonts) are served from there.
    server: { host: "127.0.0.1", port, strictPort: true, ...(options.hmr === false ? { hmr: false } : {}), fs: { allow: [REPO_ROOT, realpathSync(join(REPO_ROOT, "node_modules"))] }, proxy: {
      "/api": { target: fixture.info.url, ws: true, ...(proxyHeaders ? { headers: proxyHeaders } : {}) },
      "/.well-known/tako/environment": { target: fixture.info.url, ...(proxyHeaders ? { headers: proxyHeaders } : {}) },
    } },
    plugins: [{
      name: "isolated-preview",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = (req.url ?? "").split("?")[0]!;
          if (pathname === route) {
            void server.transformIndexHtml(route, page)
              .then((html) => { res.setHeader("content-type", "text/html"); res.end(html); })
              .catch(next);
            return;
          }
          for (const extra of extraRoutes) {
            const hit = matchRoute(extra, pathname, req.method);
            if (!hit) continue;
            void Promise.resolve().then(() => extra.handler(req, res, hit.match)).catch(next);
            return;
          }
          next();
        });
      },
    }],
  });
  // another process can take the picked port before vite binds it: pick again
  let ui!: Awaited<ReturnType<typeof serve>>;
  for (let attempt = 1; ; attempt++) {
    ui = await serve(await freeLoopbackPort());
    try {
      await ui.listen();
      break;
    } catch (error) {
      await ui.close();
      if (attempt >= 5 || !/EADDRINUSE|already in use/i.test(String((error as Error)?.message ?? error))) throw error;
    }
  }
  const base = ui.resolvedUrls?.local[0];
  if (!base) {
    await ui.close();
    throw new Error("the preview server did not report a local URL");
  }
  return {
    previewUrl: new URL(route, base).href,
    close: () => ui.close(),
  };
}

export function parkUntilSignal(): Promise<void> {
  return new Promise<void>((resolve) => {
    const settle = () => {
      process.off("SIGINT", settle);
      process.off("SIGTERM", settle);
      resolve();
    };
    process.once("SIGINT", settle);
    process.once("SIGTERM", settle);
  });
}

export async function untilFixture<T>(fixture: { info: { logPath: string } }, check: () => T | Promise<T>, timeoutMs: number, everyMs: number): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Fixture timed out; see ${fixture.info.logPath}`);
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

export interface FixtureApiOptions {
  headers?: Record<string, string>;
  observe?: (call: { method: string; path: string; status: number }) => void;
}

export function fixtureApi(baseUrl: string, options: FixtureApiOptions = {}) {
  return async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers: { "content-type": "application/json", ...options.headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(result)}`);
    options.observe?.({ method, path, status: response.status });
    return result;
  };
}
