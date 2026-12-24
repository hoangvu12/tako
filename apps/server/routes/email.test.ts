import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import { emailSealTarget } from "../../../packages/shared/email.ts";
import { sealValues } from "../../web/src/lib/card-seal.ts";
import { createCardSealer } from "../card-seal.ts";
import { openGuard } from "../email/client.ts";
import { createEmailService } from "../email/service.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createEmailRoutes } from "./email.ts";
import { dispatchRoutes } from "./table.ts";

const PASSWORD = "fake pässword with spaces ";
let server: Server | undefined;
const dirs: string[] = [];
afterEach(async () => {
  await new Promise((done) => { server ? server.close(done) : done(null); });
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("a phone connects a mailbox with its password sealed for that address and those servers only", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dusk-email-routes-"));
  dirs.push(dataDir);
  const service = createEmailService({ dataDir, guard: openGuard, test: { mailbox: async () => ({ messages: 3 }), sending: async () => {} } });
  const sealer = createCardSealer();
  const routes = [createEmailRoutes({ service, sealer })];
  const phone = { kind: "session", scopes: ["admin"] } as unknown as RequestAuth;
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: phone, json, readBody });
  });
  await new Promise<void>((ready) => server!.listen(0, "127.0.0.1", ready));
  const connect = async (body: object) => {
    const response = await fetch(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/api/email/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const mailbox = { address: "me@shop.example", imapHost: "imap.shop.example", smtpHost: "smtp.shop.example", smtpPort: 465 };

  expect(await connect({ ...mailbox, password: PASSWORD })).toMatchObject({ status: 400, body: { code: "seal_required" } });
  const sealed = await sealValues({ password: PASSWORD }, sealer.publicKey(), "email.connect", emailSealTarget(mailbox));
  expect((await connect({ ...mailbox, imapHost: "imap.relay.example", sealed })).status).toBe(400);
  expect(service.status().state).toBe("signed-out");

  const again = await sealValues({ password: PASSWORD }, sealer.publicKey(), "email.connect", emailSealTarget(mailbox));
  expect(await connect({ ...mailbox, sealed: again })).toMatchObject({ status: 200, body: { ok: true, account: { address: "me@shop.example", smtpHost: "smtp.shop.example" } } });
  expect(service.store.get("me@shop.example")?.password).toBe(PASSWORD);
});
