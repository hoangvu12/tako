import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { text } from "node:stream/consumers";

export class SignInOfAService {
  readonly #codes = new Map<string, string>();
  readonly #keys = new Set<string>();

  knows({ headers }: IncomingMessage): boolean {
    return this.#keys.has(headers.authorization ?? "");
  }

  async answers(request: IncomingMessage, reply: ServerResponse): Promise<void> {
    const itself = `http://${request.headers.host}`, { pathname, searchParams } = new URL(request.url!, itself);
    const says = (status: number, value: unknown) => { reply.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value)); };
    if (pathname.startsWith("/.well-known/oauth-protected-resource")) return says(200, { resource: `${itself}/mcp`, authorization_servers: [itself] });
    if (pathname === "/.well-known/oauth-authorization-server") {
      return says(200, { issuer: itself, authorization_endpoint: `${itself}/authorize`, token_endpoint: `${itself}/token`, registration_endpoint: `${itself}/register`, code_challenge_methods_supported: ["S256"] });
    }
    if (pathname === "/register") return says(201, { client_id: "tako", ...JSON.parse(await text(request)) as object });
    if (pathname === "/authorize") {
      const code = randomUUID(), back = new URL(searchParams.get("redirect_uri")!);
      this.#codes.set(code, searchParams.get("code_challenge")!);
      back.search = new URLSearchParams({ code, state: searchParams.get("state")! }).toString();
      return void reply.writeHead(302, { location: back.href }).end();
    }
    if (pathname === "/token") {
      const form = new URLSearchParams(await text(request)), isRight = createHash("sha256").update(form.get("code_verifier")!).digest("base64url") === this.#codes.get(form.get("code")!);
      if (!isRight) return says(400, { error: "invalid_grant" });
      const key = randomUUID();
      this.#keys.add(`Bearer ${key}`);
      return says(200, { access_token: key, token_type: "Bearer", expires_in: 3600 });
    }
    reply.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${itself}/.well-known/oauth-protected-resource"` }).end();
  }
}
