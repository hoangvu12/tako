import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { json } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { afterAll } from "vite-plus/test";
import { complain, onRedTell } from "./witness.ts";

type Reply = { status: number; body: unknown };
type Does = "reads" | "changes";
type Tools = Readonly<Record<string, Does | readonly [Does, ...takes: string[]]>>;

export const CALL_BY_HAND = "custom_api_call", NEWS = "something_new";
const HOUR_IN_SECONDS = 3_600, VERSION = "1.0.0", COMES_BACK_TO = "https://secrets.activepieces.com/redirect";
const NO: Reply = { status: 401, body: { error: { message: "This sign-in is not valid." } } };

export class PretendApp {
  readonly name: string;
  readonly got: { account: string; tool: string; input: unknown }[] = [];
  readonly #tools: Readonly<Record<string, { does: Does; takes: string[] }>>;
  readonly #news: { id: string; text: string }[] = [];
  #looks = 0;
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-pretend-app-"));
  readonly #accountOf = new Map<string, string>();
  readonly #letsNobodyRenew = new Set<string>();
  readonly #server = createServer((request, reply) => void this.#serves(request, reply).catch((error: Error) => complain(new Error(`the pretend app "${this.name}" refused: ${error.message}`))));
  #signIns = 0;
  #losesTheNext = false;

  constructor(name: string, tools: Tools) {
    this.name = name;
    this.#tools = Object.fromEntries(Object.entries(tools).map(([tool, about]) => {
      const [does, ...takes] = typeof about === "string" ? [about, "text"] as const : about;
      return [tool, { does, takes }];
    }));
    onRedTell(() => `The pretend app "${name}" got: ${JSON.stringify(this.got)}`);
    afterAll(() => {
      this.#server.closeAllConnections();
      this.#server.close();
      rmSync(this.#folder, { recursive: true, force: true });
    });
  }

  async opens(): Promise<Record<string, string>> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    const address = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    this.#writesItsPackage(address);
    return { TAKO_APP_CATALOG_DIR: this.#folder, TAKO_APP_SIGN_IN_SERVICE: address };
  }

  keyOf(account: string): string {
    const key = `key-of-${account}`;
    this.#accountOf.set(key, account);
    return key;
  }

  signsIn(account: string, signInPage: string): string {
    const state = new URL(signInPage).searchParams.get("state")!;
    return `${COMES_BACK_TO}?${new URLSearchParams({ code: `code-of-${account}`, state })}`;
  }

  endsTheSignInOf(account: string, { mayRenew }: { mayRenew: boolean }): void {
    for (const [token, owner] of this.#accountOf) if (owner === account) this.#accountOf.delete(token);
    if (!mayRenew) this.#letsNobodyRenew.add(account);
  }

  hasNews(text: string): void {
    this.#news.push({ id: `news-${this.#news.length + 1}`, text });
  }

  async isLookedInto(looks: () => Promise<void>): Promise<void> {
    const before = this.#looks;
    while (this.#looks === before) await looks();
  }

  protected answersTo(tool: string, account: string, _input: Record<string, unknown>): unknown {
    return { done: tool, by: account };
  }

  losesItsNextAnswer(): void {
    this.#losesTheNext = true;
  }

  #writesItsPackage(address: string): void {
    const content = join(this.#folder, "package"), archive = join(this.#folder, "package.tgz");
    mkdirSync(content);
    copyFileSync(fileURLToPath(new URL("pretend-app-package.cjs", import.meta.url)), join(content, "index.cjs"));
    writeFileSync(join(content, "package.json"), JSON.stringify({ name: this.name, version: VERSION, main: "index.cjs" }));
    writeFileSync(join(content, "app.json"), JSON.stringify({ address, label: this.name, tools: this.#tools }));
    execFileSync("tar", ["-czf", archive, "-C", this.#folder, "package"]);
    const actions = Object.entries(this.#tools).map(([name, { does }]) => ({ name, label: name, about: name, effect: does === "reads" ? "read" : "write" }));
    const callByHand = { name: CALL_BY_HAND, label: "Custom API Call", about: "Calls any page of the app.", effect: "write", raw: true };
    const app = {
      id: this.name, label: this.name, about: "A pretend app.", categories: ["productivity"], actions: actions.length, logo: "",
      ways: [{ kind: "sign-in", fields: [] }, { kind: "key", fields: [{ name: "secret_text", label: "Key", kind: "secret", required: true }] }],
      package: this.name, version: VERSION, main: "index.cjs", keyAuthType: "SECRET_TEXT", signInDefaults: { address },
      signIn: { clientId: "tako", authorizeUrl: "https://pretend.example/sign-in", tokenUrl: "https://pretend.example/token", scopes: ["all"], pkce: true },
      files: [{ unpackInto: "", url: `${address}/package.tgz`, integrity: `sha512-${createHash("sha512").update(readFileSync(archive)).digest("base64")}` }],
    };
    writeFileSync(join(this.#folder, "apps.json"), JSON.stringify([app]));
    writeFileSync(join(this.#folder, "actions.json"), JSON.stringify({ [this.name]: [...actions, callByHand] }));
    writeFileSync(join(this.#folder, "events.json"), JSON.stringify({ [this.name]: [{ name: NEWS, label: "Something New", about: "Something new came.", way: "check" }] }));
  }

  async #serves(request: IncomingMessage, reply: ServerResponse): Promise<void> {
    const { pathname } = new URL(request.url!, "http://app");
    if (pathname === "/package.tgz") return void reply.end(readFileSync(join(this.#folder, "package.tgz")));
    const { status, body } = request.method === "GET" ? this.#tellsItsNumber(pathname) : this.#answers(pathname, await json(request) as Record<string, string>, request.headers.authorization);
    if (this.#losesTheNext && pathname.startsWith("/tools/")) {
      this.#losesTheNext = false;
      return void reply.destroy();
    }
    reply.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  }

  #tellsItsNumber(page: string): Reply {
    if (page !== "/apps") throw new Error(`it does not know ${page}`);
    return { status: 200, body: { [this.name]: { clientId: "tako" } } };
  }

  #answers(page: string, asked: Record<string, string>, authorization = ""): Reply {
    if (page === "/claim") {
      const account = /^code-of-(.+)$/.exec(asked.code!)?.[1];
      this.#letsNobodyRenew.delete(account!);
      return this.#letsIn(account);
    }
    if (page === "/refresh") return this.#letsIn(/^renewal-of-(.+)$/.exec(asked.refreshToken!)?.[1]);
    const account = this.#accountOf.get(authorization.replace("Bearer ", ""));
    if (!account) return NO;
    if (page === "/me") return { status: 200, body: { email: `${account}@example.com` } };
    if (page === "/news") {
      this.#looks += 1;
      return { status: 200, body: this.#news };
    }
    const tool = page.replace("/tools/", "");
    if (tool !== CALL_BY_HAND && !Object.hasOwn(this.#tools, tool)) throw new Error(`it does not know ${page}`);
    this.got.push({ account, tool, input: asked });
    return { status: 200, body: this.answersTo(tool, account, asked) };
  }

  #letsIn(account: string | undefined): Reply {
    if (!account || this.#letsNobodyRenew.has(account)) return { status: 400, body: { error: "invalid_grant" } };
    const token = `access-${++this.#signIns}-of-${account}`;
    this.#accountOf.set(token, account);
    return { status: 200, body: { access_token: token, refresh_token: `renewal-of-${account}`, expires_in: HOUR_IN_SECONDS } };
  }
}
