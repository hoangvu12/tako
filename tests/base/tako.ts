import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll } from "vite-plus/test";
import { Clock } from "./clock.ts";
import { LiveConnection } from "./live-connection.ts";
import { Person } from "./person.ts";
import { PretendAi } from "./pretend-ai.ts";
import { PretendProgramAi } from "./pretend-program-ai.ts";
import { PretendWebAi } from "./pretend-web-ai.ts";
import { serverCommand } from "./server-command.ts";
import { startTimeLeft, withinTimeLeft } from "./time-left.ts";
import { onRedTell } from "./witness.ts";

export interface TakoSettings { permissionMode: "auto" | "full" | "supervised" }

const END_OF_LOG = 3_000;

async function freePorts(count: number): Promise<number[]> {
  const doors = await Promise.all(Array.from({ length: count }, async () => {
    const door = createServer().listen(0, "127.0.0.1");
    await once(door, "listening");
    return door;
  }));
  const ports = doors.map((door) => (door.address() as AddressInfo).port);
  for (const door of doors) door.close();
  return ports;
}

export class Tako {
  readonly clock: Clock;
  readonly #settings: TakoSettings;
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-from-outside-"));
  readonly #live = new LiveConnection();
  readonly #ai = new PretendAi();
  readonly #webAi = new PretendWebAi(this.#ai);
  readonly #programAi = new PretendProgramAi(this.#ai);
  readonly #dataDir = join(this.#folder, "data");
  #server: ChildProcess | undefined;
  #log = "";
  person!: Person;

  constructor(settings: TakoSettings) {
    this.#settings = settings;
    this.clock = new Clock(this.#dataDir);
    onRedTell(() => `Last things on the live connection:\n${this.#live.lastSeen.join("\n")}`);
    onRedTell(() => `End of the server's log:\n${this.#log.slice(-END_OF_LOG)}`);
  }

  async starts(): Promise<void> {
    const home = `${this.#dataDir}-home`, temp = join(this.#folder, "tmp"), programs = join(this.#folder, "programs");
    for (const folder of [this.#dataDir, home, temp, programs]) mkdirSync(folder);
    symlinkSync(process.execPath, join(programs, "node"));
    await this.#programAi.movesInto(programs);
    const [port, webhookPort] = await freePorts(2);
    const url = `http://127.0.0.1:${port}`;
    const [program, ...words] = serverCommand();
    const server = spawn(program!, words, {
      cwd: this.#folder,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        TAKO_DATA_DIR: this.#dataDir, TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(webhookPort),
        HOME: home, TMPDIR: temp, TZ: "UTC",
        PATH: programs, TAKO_TEST_SEALED_PATH: "1", TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
        TAKO_DEFAULT_PERMISSION_MODE: this.#settings.permissionMode, TAKO_TEST_MOVED_CLOCK: "1",
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
      },
    });
    this.#server = server;
    for (const output of [server.stdout, server.stderr]) output.setEncoding("utf8").on("data", (piece: string) => { this.#log += piece; });
    const died = once(server, "exit").then(([code, signal]) => { throw new Error(`the server ended before it was ready: ${signal ?? code}\n${this.#log.slice(-END_OF_LOG)}`); });
    await withinTimeLeft("the server is ready", Promise.race([this.#ready(url), died]));
    await this.#live.open(url);
    const connection = await new Person(url, this.#live, this.#ai, "").asks<{ instanceId: string }>("POST", "/api/instances/openai-compat", {
      displayName: "Pretend AI", url: await this.#webAi.opens(), key: "pretend-key", models: this.#ai.models,
    });
    this.person = new Person(url, this.#live, this.#ai, connection.instanceId);
  }

  async ends(): Promise<void> {
    this.#live.close();
    this.#webAi.closes();
    this.#programAi.closes();
    if (this.#server?.exitCode === null) {
      const ended = once(this.#server, "exit");
      this.#server.kill();
      await ended;
    }
    rmSync(this.#folder, { recursive: true, force: true, maxRetries: 5 });
  }

  async #ready(url: string): Promise<void> {
    for (;;) {
      const health = await fetch(`${url}/api/health`).then((response) => response.json() as Promise<{ app?: string }>, () => undefined);
      if (health?.app === "tako") return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

export function takoForThisFile(settings: TakoSettings): Tako {
  const tako = new Tako(settings);
  beforeAll(async () => {
    startTimeLeft();
    await tako.starts();
  });
  afterAll(() => tako.ends());
  return tako;
}
