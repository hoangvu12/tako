import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface FcmPush { token: string; data: Record<string, string> }

/** A loopback FCM: a service account whose token endpoint and send endpoint are this server, so a fixture sends real FCM
 * requests and a test reads what each phone token was sent. */
export async function startFakeFcm(): Promise<{ env: NodeJS.ProcessEnv; pushes: FcmPush[]; close(): void }> {
  const pushes: FcmPush[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; }).on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/token") return res.end(JSON.stringify({ access_token: "fake-fcm-access", expires_in: 3600 }));
      const message = (JSON.parse(body) as { message: { token: string; data?: Record<string, string> } }).message;
      pushes.push({ token: message.token, data: message.data ?? {} });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dir = mkdtempSync(join(tmpdir(), "dusk-fake-fcm-"));
  const accountFile = join(dir, "service-account.json");
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(accountFile, JSON.stringify({
    project_id: "fake-project", client_email: "push@fake-project.example", token_uri: `${origin}/token`,
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  }));
  return {
    env: { DUSK_FCM_SERVICE_ACCOUNT_FILE: accountFile, DUSK_FCM_HOST: origin },
    pushes,
    close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}
