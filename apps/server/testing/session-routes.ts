import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createOwnMcpHttpRoutes } from "../routes/own-mcp-http.ts";

export async function serveSessionRoutes(): Promise<() => Promise<void>> {
  const routes = createOwnMcpHttpRoutes(() => null);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    void routes({ req, res, url, path: url.pathname, method: req.method ?? "GET", auth: {} as RequestAuth, json, readBody }).then(() => {
      if (!res.headersSent) json(res, 404, { error: "not found" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const saved = process.env.TAKO_PORT;
  process.env.TAKO_PORT = String((server.address() as AddressInfo).port);
  return async () => {
    if (saved === undefined) delete process.env.TAKO_PORT; else process.env.TAKO_PORT = saved;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
