import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { create } from "tar";

import type { Catalog } from "../app-actions/catalog.ts";

const TOKEN = "stand-in-token-1";
const VERSION = "1.0.0";

export interface StandInApp {
  /** For `createAppActions({ catalog })`. */
  catalog: Catalog;
  /** For a whole server: `DUSK_APP_CATALOG_DIR`. */
  catalogDir: string;
  /** What a person types to connect it with a key. */
  key: { address: string; token: string };
  /** What the service holds, and every request it got. */
  notes: { id: string; text: string }[];
  mails: Record<string, unknown>[];
  requests: { method: string; path: string; headers: IncomingMessage["headers"] }[];
  /** From now on only this token is taken. */
  setToken(token: string): void;
  close(): Promise<void>;
}

/** An app called "stand-in" with a service behind it: its package is downloaded, checked and run like a real one. */
export async function startStandInApp(): Promise<StandInApp> {
  const folder = mkdtempSync(join(tmpdir(), "stand-in-app-"));
  mkdirSync(join(folder, "package"));
  copyFileSync(new URL("./stand-in-app/index.cjs", import.meta.url), join(folder, "package", "index.cjs"));
  writeFileSync(join(folder, "package", "package.json"), JSON.stringify({ name: "stand-in", version: VERSION, main: "index.cjs" }));
  await create({ cwd: folder, file: join(folder, "package.tgz"), gzip: true }, ["package"]);
  const archive = readFileSync(join(folder, "package.tgz"));

  let token = TOKEN;
  const notes: StandInApp["notes"] = [{ id: "1", text: "First note" }];
  const mails: StandInApp["mails"] = [];
  const requests: StandInApp["requests"] = [];
  const server = createServer(async (request, response) => {
    const path = request.url ?? "/";
    const answer = (status: number, body: unknown) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
    if (path === "/package.tgz") return void response.end(archive);
    requests.push({ method: request.method ?? "", path, headers: request.headers });
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown> : {};
    const status = Number(/^\/answer\/(\d+)$/u.exec(path)?.[1]);
    if (status) return answer(status, { error: { message: `Answered ${status}` } });
    if (path === "/inside") return answer(200, { ok: false, error: "invalid_auth" });
    const elsewhere = /^\/go\/(.+)$/u.exec(path)?.[1];
    if (elsewhere) { response.writeHead(302, { location: decodeURIComponent(elsewhere) }); return void response.end(); }
    if (request.headers.authorization !== `Bearer ${token}`) return answer(401, { error: { message: "The token isn't right." } });
    if (path === "/me") return answer(200, { email: "person@example.com" });
    if (path === "/mails") { mails.push(body); return answer(200, { id: `mail-${mails.length}` }); }
    if (path === "/notes" && request.method === "GET") return answer(200, notes);
    if (path === "/notes") { const note = { id: String(notes.length + 1), ...body } as StandInApp["notes"][number]; notes.push(note); return answer(200, note); }
    const at = notes.findIndex((note) => path === `/notes/${note.id}`);
    if (at < 0) return answer(404, { error: { message: "There is no such thing." } });
    if (request.method === "DELETE") notes.splice(at, 1);
    return answer(200, { ok: true });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const actions: Catalog["actions"] = {
    "stand-in": [
      { name: "list_notes", label: "List Notes", about: "Reads the notes.", effect: "read" },
      { name: "add_note", label: "Add Note", about: "Adds a note.", effect: "write" },
      { name: "delete_note", label: "Delete Note", about: "Deletes a note.", effect: "delete" },
      { name: "send_mail", label: "Send Email", about: "Sends an email.", effect: "write" },
      { name: "get_file", label: "Download File", about: "Gives a file.", effect: "read" },
      { name: "add_slowly", label: "Add Note Slowly", about: "Adds a note and answers a minute later.", effect: "write" },
      { name: "visit", label: "Visit Address", about: "Asks any address with certificate checking turned off.", effect: "read" },
      { name: "look_around", label: "Look Around", about: "Says what the package can reach on this computer.", effect: "read" },
      { name: "wait_for_reply", label: "Wait for a Reply", about: "Works only inside a flow, after adding a note when it has a text.", effect: "write" },
      { name: "custom_api_call", label: "Custom API Call", about: "Calls any path of the service.", effect: "write", raw: true },
    ],
  };
  const addressField = { name: "address", label: "Address", kind: "text", required: true } as const;
  const catalog: Catalog = {
    apps: [{
      id: "stand-in", label: "Stand-in", about: "An app for tests.", categories: ["productivity"], actions: actions["stand-in"]!.length,
      ways: [{ kind: "sign-in", fields: [addressField] }, { kind: "key", fields: [addressField, { name: "token", label: "Token", kind: "secret", required: true }] }],
      package: "stand-in", version: VERSION, main: "index.cjs", logo: "", key: "CUSTOM_AUTH",
      signIn: { authorizeUrl: "{address}/authorize", tokenUrl: "{address}/token", scopes: ["notes"], pkce: true, parameters: { access_type: "offline", prompt: "consent" } },
      files: [{ path: "", url: `${address}/package.tgz`, integrity: `sha512-${createHash("sha512").update(archive).digest("base64")}` }],
    }],
    actions,
  };
  writeFileSync(join(folder, "apps.json"), JSON.stringify(catalog.apps));
  writeFileSync(join(folder, "actions.json"), JSON.stringify(actions));

  return {
    catalog, catalogDir: folder, key: { address, token: TOKEN }, notes, mails, requests,
    setToken: (next) => { token = next; },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
