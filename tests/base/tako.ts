import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, inject, onTestFinished } from "vite-plus/test";
import { botsBrowser, startsChromeOnce } from "./bots-browser.ts";
import { Clock } from "./clock.ts";
import { filesWith } from "./files-with.ts";
import { GIT_KNOWS_NOBODY, GitFolder, whereIs } from "./git-folder.ts";
import type { HomeNetwork } from "./home-network.ts";
import type { LastRelease } from "./last-release.ts";
import { leavesLeftovers } from "./leftovers.ts";
import { LiveConnection } from "./live-connection.ts";
import { ManyFiles } from "./many-files.ts";
import { MessageStore } from "./message-store.ts";
import { OldChatBetweenBots } from "./old-chat-between-bots.ts";
import { OUTSIDE_LEADS_NOWHERE } from "./outside-addresses.ts";
import type { PersonsBrowser } from "./persons-browser.ts";
import { Person, type AiAccount, type SignIn } from "./person.ts";
import { PretendAi } from "./pretend-ai.ts";
import type { PretendApp } from "./pretend-app.ts";
import type { PretendCertificate } from "./pretend-certificate.ts";
import type { PretendClaudeAccounts } from "./pretend-claude-accounts.ts";
import type { PretendCheckingAi } from "./pretend-checking-ai.ts";
import type { PretendMailbox } from "./pretend-mailbox.ts";
import type { PretendNpm } from "./pretend-npm.ts";
import type { PretendEngine } from "./pretend-engine.ts";
import { PretendProgramAi } from "./pretend-program-ai.ts";
import type { PretendPhone, PretendPhones } from "./pretend-phones.ts";
import type { PretendVoiceService } from "./pretend-voice-service.ts";
import { PretendWebAi } from "./pretend-web-ai.ts";
import { familyOf, stillRunning, type Running } from "./processes.ts";
import { serverCommand } from "./server-command.ts";
import { runsTheTakoCommand, type ScriptEnded } from "./tako-command.ts";
import { comesTrue, startTimeLeft, withinTimeLeft } from "./time-left.ts";
import { savesAFinishedVoice, type FinishedVoice } from "./voices.ts";
import { onRedTell } from "./witness.ts";

export interface Installed {
  readonly command: string[];
  installsInto(programs: string): Record<string, string> | Promise<Record<string, string>>;
}

export interface TakoSettings {
  permissionMode: "auto" | "full" | "supervised";
  startsAt?: number;
  botsHaveABrowser?: true | "one for all";
  givesUpAFrozenPageAfterMs?: number;
  trusts?: PretendCertificate;
  offers?: PretendApp;
  standsIn?: HomeNetwork;
  startsAs?: LastRelease;
  disk?: "nearly full";
  voices?: FinishedVoice[];
  installed?: Installed;
  hasGit?: true;
  hasSsh?: true;
  installsFrom?: PretendNpm;
  botsLeaveProgramsRunning?: true;
  hasTheFreeAi?: true;
  phones?: PretendPhones;
  voiceService?: PretendVoiceService;
  engines?: PretendEngine[];
  reaches?: OutsideService[];
  personsBrowser?: PersonsBrowser;
}

interface OutsideService { opens(): Promise<Record<string, string>> }

type SignedIn = "with a token" | "in the app's window" | "for chats only";

const MORE_ROOM_THAN_ANY_DISK_HAS_MB = "1000000000", TAKO_LOOKS_AT_THE_DISK_WITHIN_MS = 6_000, COMPUTERS_LOOK_FOR_EACH_OTHER_WITHIN_MS = 6_000;
const END_OF_LOG = 3_000, FILE_OF_LOGINS = "logins.json.enc";

const LONGEST_FIRST_START_OF_CHROME_MS = 60_000;
const PORTS_OF_THIS_PROCESS = 10, FIRST_PORT = 20_000, PROCESSES = 1_200;
let nextPort = FIRST_PORT + (process.pid % PROCESSES) * PORTS_OF_THIS_PROCESS;

async function isFree(port: number): Promise<boolean> {
  const door = createServer().listen(port, "127.0.0.1");
  const opened = await once(door, "listening").then(() => true, () => false);
  door.close();
  return opened;
}

async function freePort(): Promise<number> {
  for (;;) {
    const port = nextPort++;
    if (await isFree(port)) return port;
  }
}

export class Tako {
  readonly clock: Clock;
  readonly store: MessageStore;
  readonly oldChatBetweenBots: OldChatBetweenBots;
  readonly checkingAi: PretendCheckingAi;
  readonly claudeAccounts: PretendClaudeAccounts;
  readonly #settings: TakoSettings;
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-from-outside-"));
  readonly #live = new LiveConnection();
  readonly #ai: PretendAi;
  readonly webAi: PretendWebAi;
  readonly #programAi: PretendProgramAi;
  readonly #dataDir = join(this.#folder, "data");
  readonly #home = `${this.#dataDir}-home`;
  readonly #temp = join(this.#folder, "tmp");
  readonly #programs = join(this.#folder, "programs");
  #ports: number[] = [];
  #browser: Record<string, string> = {};
  #app: Record<string, string> = {};
  #phones: Record<string, string> = {};
  #voiceService: Record<string, string> = {};
  #reached: Record<string, string> = {};
  #network: Record<string, string> = {};
  #updates: Record<string, string> = {};
  #isUpdated = false;
  #server: ChildProcess | undefined;
  readonly #family: Running[] = [];
  #log = "";
  person!: Person;

  constructor(settings: TakoSettings) {
    this.#settings = settings;
    this.#ai = settings.standsIn?.ai ?? new PretendAi();
    this.webAi = new PretendWebAi(this.#ai);
    this.#programAi = new PretendProgramAi(this.#ai);
    this.clock = new Clock(this.#dataDir);
    this.store = new MessageStore(this.#dataDir);
    this.oldChatBetweenBots = new OldChatBetweenBots(this.#dataDir);
    this.checkingAi = this.#ai.checking;
    this.claudeAccounts = this.#programAi.accounts;
    onRedTell(() => `Last things on the live connection:\n${this.#live.lastSeen.join("\n")}`);
    onRedTell(() => `End of the server's log:\n${this.#log.slice(-END_OF_LOG)}`);
  }

  async starts(): Promise<void> {
    await this.startsInAnEmptyHome();
    await this.#isUsedBy(await this.#signsAPersonIn("with a token"));
  }

  async startsInAnEmptyHome(): Promise<void> {
    for (const folder of [this.#dataDir, this.#home, this.#temp, this.#programs]) mkdirSync(folder);
    symlinkSync(process.execPath, join(this.#programs, "node"));
    for (const voice of this.#settings.voices ?? []) savesAFinishedVoice(this.#dataDir, voice);
    if (this.#settings.hasGit) symlinkSync(whereIs("git"), join(this.#programs, "git"));
    if (this.#settings.hasSsh) for (const name of ["ssh", "ssh-keygen"] as const) symlinkSync(whereIs(name), join(this.#programs, name));
    if (this.#settings.botsLeaveProgramsRunning) symlinkSync(whereIs("ps"), join(this.#programs, "ps"));
    if (this.#settings.hasTheFreeAi) this.#getsTheFreeAi(join(this.#programs, "opencode"));
    await this.#programAi.movesInto(this.#programs);
    for (const engine of this.#settings.engines ?? []) await engine.movesInto(this.#programs, this.#home, this.#ai);
    const instances = Object.assign({}, ...(this.#settings.engines ?? []).map((engine) => engine.instances)) as Record<string, unknown>;
    if (Object.keys(instances).length > 0) writeFileSync(join(this.#dataDir, "config.json"), JSON.stringify({ instances }));
    this.#ports = [await freePort(), await freePort()];
    if (this.#settings.botsHaveABrowser) this.#browser = await botsBrowser();
    if (this.#settings.phones) this.#phones = await this.#settings.phones.opens();
    if (this.#settings.voiceService) this.#voiceService = await this.#settings.voiceService.opens();
    this.#reached = Object.assign({}, ...await Promise.all((this.#settings.reaches ?? []).map((service) => service.opens())));
    if (this.#settings.personsBrowser) Object.assign(this.#reached, await this.#settings.personsBrowser.opens(this.#dataDir));
    if (this.#settings.offers) this.#app = await this.#settings.offers.opens();
    const webAi = await this.webAi.opens();
    if (this.#settings.standsIn) this.#network = await this.#settings.standsIn.connects(this.#folder, webAi);
    if (this.#settings.installed) this.#updates = await this.#settings.installed.installsInto(this.#programs);
    if (this.#settings.installsFrom) this.#updates = await this.#settings.installsFrom.opens(this.#programs, this.#programAi);
    if (this.#settings.startsAt) this.clock.isSetTo(this.#settings.startsAt);
    await this.#comesUp();
  }

  async pairsABrowserWithThePrintedCode(): Promise<void> {
    const code = await comesTrue("Tako prints a pairing code", () => /^pairing code: +(\S+)$/m.exec(this.#log)?.[1]);
    await this.#isUsedBy(await this.#pairsWith(code, "in the app's window"));
  }

  async #isUsedBy(signIn: SignIn): Promise<void> {
    const connection = await new Person(this.address, this.#live, this.#ai, signIn, "").asks<{ instanceId: string }>("POST", "/api/instances/openai-compat", {
      displayName: "Pretend AI", url: this.webAi.address, key: "pretend-key", models: this.#ai.models,
    });
    this.person = new Person(this.address, this.#live, this.#ai, signIn, connection.instanceId);
    if (this.#settings.botsHaveABrowser) await this.person.letsBotsOpenThisNetwork(true);
    if (this.#settings.botsHaveABrowser === "one for all") await this.person.sharesOneBrowserWithAllBots();
  }

  async isOffUntil(at: number, meanwhile: () => void | Promise<void> = () => {}): Promise<void> {
    await this.#goesDown("SIGTERM");
    await meanwhile();
    this.clock.isSetTo(at);
    await this.#comesUpAgain();
  }

  async isSwitchedOff(): Promise<void> {
    await this.#goesDown("SIGTERM");
  }

  async isSwitchedOn(): Promise<void> {
    await this.#comesUpAgain();
  }

  async isSwitchedOffAndOn(meanwhile?: () => void | Promise<void>): Promise<void> {
    await this.isOffUntil(this.clock.now(), meanwhile);
  }

  async cleansUpByItself(): Promise<void> {
    await this.isSwitchedOffAndOn(() => leavesLeftovers(this.#dataDir));
    await this.clock.goesOnTo(this.clock.now() + TAKO_LOOKS_AT_THE_DISK_WITHIN_MS);
  }

  async getsAFinishedVoice(voice: FinishedVoice): Promise<void> {
    await this.isSwitchedOffAndOn(() => savesAFinishedVoice(this.#dataDir, voice));
  }

  spoilsItsFileOfLogins(words: string): void {
    writeFileSync(join(this.#dataDir, FILE_OF_LOGINS), words);
  }

  losesItsFileOfSettings(): void {
    rmSync(join(this.#dataDir, "shared-settings.json"));
  }

  async whileItCannotSaveIts(what: "bots" | "routines", act: () => Promise<void>): Promise<void> {
    const file = join(this.#dataDir, `${what}.json`), aside = `${file}.aside`;
    renameSync(file, aside);
    mkdirSync(file);
    try {
      await act();
    } finally {
      rmdirSync(file);
      renameSync(aside, file);
    }
  }

  async runsAScript(...words: string[]): Promise<ScriptEnded> {
    return await runsTheTakoCommand(this.address, this.#home, words);
  }

  async isUpdated(): Promise<void> {
    this.#isUpdated = true;
    await this.isSwitchedOffAndOn();
  }

  async isKilledAndStartsAgain(): Promise<void> {
    await this.#goesDown("SIGKILL");
    await this.#comesUpAgain();
  }

  async isKilledWhileItBringsTheBackupBack(): Promise<void> {
    await this.#goesDown("SIGTERM");
    const files = new ManyFiles(this.#dataDir), begin = files.beginToMove();
    this.#starts();
    await begin;
    await this.#goesDown("SIGKILL");
    if (!files.areHalfMoved()) throw new Error("Tako was not killed in the middle of bringing the backup back");
    await this.#comesUpAgain();
  }

  async runs(words: string): Promise<void> {
    await comesTrue(`a program that Tako started runs with "${words}"`, () => familyOf(this.#server!.pid!).some(({ command }) => command.includes(words)));
  }

  get leftRunning(): string[] {
    return stillRunning(this.#family).map(({ command }) => command);
  }

  async portsInUse(): Promise<number[]> {
    const free = await Promise.all(this.#ports.map(isFree));
    return this.#ports.filter((_, index) => !free[index]);
  }

  async isBackByItself(): Promise<void> {
    await this.#isUp(this.#server!);
    await this.person.looksAtTheAppAgain();
  }

  async #comesUpAgain(): Promise<void> {
    await this.#comesUp();
    await this.person.looksAtTheAppAgain();
  }

  async ends(): Promise<void> {
    this.webAi.closes();
    this.#programAi.closes();
    if (this.#server) await this.#goesDown("SIGTERM");
    for (const { pid } of stillRunning(this.#family)) process.kill(pid, "SIGKILL");
    rmSync(this.#folder, { recursive: true, force: true, maxRetries: 5 });
  }

  async answersAProgram(method: string, address: string, body: unknown): Promise<{ status: number; said: unknown }> {
    const response = await fetch(this.address + address, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, said: await response.json() };
  }

  filesWith(words: string): string[] {
    return filesWith(words, this.#folder);
  }

  hasAFolderCalled(name: string): boolean {
    return readdirSync(this.#folder, { recursive: true, withFileTypes: true }).some((entry) => entry.name === name && entry.isDirectory());
  }

  async isAskedForItsBots(by: "the person's other computer" | "somebody else's computer"): Promise<{ status: number; said: string }> {
    return await this.#settings.standsIn!.isAskedForItsBots(this.#folder, by);
  }

  async hearsFromItsOtherComputers(): Promise<void> {
    await this.clock.goesOnTo(this.clock.now() + COMPUTERS_LOOK_FOR_EACH_OTHER_WITHIN_MS, { mayCallsStayOpen: true });
  }

  async losesEveryFileWith(words: string): Promise<void> {
    await comesTrue(`no file of this computer has "${words}"`, () => this.filesWith(words).length === 0);
  }

  async placesWith(words: string): Promise<string[]> {
    const said = {
      "the server's log": this.#log,
      "the live connection": this.#live.everythingSeen,
      "what the AI was given": this.#ai.everythingGiven,
      ...await this.person.everythingTheServerAnswers(),
    };
    return [...Object.entries(said).filter(([, text]) => text.includes(words)).map(([place]) => place), ...this.filesWith(words)];
  }

  async personOnAnotherDevice(signedIn: SignedIn = "with a token"): Promise<Person> {
    return new Person(this.address, this.#live, this.#ai, await this.#signsAPersonIn(signedIn), this.person.webAi);
  }

  async linksAPhone(phones: PretendPhones): Promise<PretendPhone> {
    const phone = phones.newPhone();
    const { said: pairing } = await this.answersAProgram("POST", "/api/mobile/pairing", { scopes: ["admin", "client"], companion: [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }] });
    const { secret } = (pairing as { payload: { grant: { secret: string } } }).payload.grant;
    const { said: linked } = await this.answersAProgram("POST", "/api/mobile/redeem", { secret, attemptId: `${phone.token}-links-itself`, device: { name: phone.token, platform: "android" } });
    const itself = new Person(this.address, this.#live, this.#ai, { authorization: `Bearer ${(linked as { token: string }).token}` }, this.person.webAi);
    await itself.asks("PUT", "/api/mobile/push", { service: "fcm", token: phone.token, draws: true, previewKey: phone.previewKey });
    return phone;
  }

  hasAProject(name: string): GitFolder {
    return GitFolder.withAReadme(join(this.#folder, name));
  }

  async hasAClaudeAccount(name: string): Promise<AiAccount> {
    const { account, folder } = await this.#addsAClaudeAccount(name);
    this.claudeAccounts.signsIn(name, folder);
    return account;
  }

  async hasAClaudeAccountNotSignedInYet(name: string): Promise<AiAccount> {
    const { account, folder } = await this.#addsAClaudeAccount(name);
    this.claudeAccounts.isNotSignedInYet(name, folder);
    await this.person.looksAtTheModelsOf(account.id);
    return account;
  }

  async #addsAClaudeAccount(name: string): Promise<{ account: AiAccount; folder: string }> {
    const { instanceId, instances } = await this.person.asks<{ instanceId: string; instances: { instanceId: string; claudeAccount?: { configDir: string } }[] }>("POST", "/api/instances/claude-accounts", { displayName: name });
    return { account: { id: instanceId }, folder: instances.find((one) => one.instanceId === instanceId)!.claudeAccount!.configDir };
  }

  async connects(mailbox: PretendMailbox): Promise<void> {
    const { said } = await this.answersAProgram("POST", "/api/email/accounts", await mailbox.opens());
    if (!(said as { sending?: { ok: boolean } }).sending?.ok) throw new Error(`the mailbox was not connected: ${JSON.stringify(said)}`);
  }

  #getsTheFreeAi(program: string): void {
    copyFileSync(new URL("./pretend-opencode.mjs", import.meta.url), program);
    chmodSync(program, 0o755);
  }

  async #signsAPersonIn(signedIn: SignedIn): Promise<SignIn> {
    const opened = await this.answersAProgram("POST", "/api/auth/pairing", { scopes: signedIn === "for chats only" ? ["client"] : ["admin", "client"] });
    return await this.#pairsWith((opened.said as { code: string }).code, signedIn);
  }

  async #pairsWith(code: string, signedIn: SignedIn): Promise<SignIn> {
    const paired = await fetch(`${this.address}/api/auth/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, label: "The person", cookie: signedIn !== "with a token" }) });
    if (!paired.ok) throw new Error(`the pairing code ${code} was refused: ${await paired.text()}`);
    const [cookie] = paired.headers.getSetCookie();
    return cookie ? { cookie: cookie.split(";")[0]! } : { authorization: `Bearer ${(await paired.json() as { token: string }).token}` };
  }

  get address(): string {
    return `http://127.0.0.1:${this.#ports[0]}`;
  }

  #starts(): ChildProcess {
    const [port, webhookPort] = this.#ports;
    const { startsAs, installed } = this.#settings;
    const [program, ...words] = installed?.command ?? (this.#isUpdated ? undefined : startsAs?.command) ?? serverCommand();
    const pageFolder = inject("pageFolder");
    const server = spawn(program!, [...this.#settings.personsBrowser?.startsTheServerWith ?? [], ...words], {
      cwd: this.#folder,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        TAKO_DATA_DIR: this.#dataDir, TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(webhookPort),
        HOME: this.#home, TMPDIR: this.#temp, TZ: "UTC",
        PATH: this.#programs, TAKO_TEST_SEALED_PATH: "1", TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
        TAKO_DEFAULT_PERMISSION_MODE: this.#settings.permissionMode, TAKO_TEST_MOVED_CLOCK: "1", TAKO_SELF_HOSTED: "1", ...OUTSIDE_LEADS_NOWHERE, ...this.#browser, ...this.#app, ...this.#phones, ...this.#voiceService, ...this.#reached, ...this.#updates, ...this.#network,
        ...(this.#settings.hasGit ? GIT_KNOWS_NOBODY : {}),
        ...(this.#settings.trusts ? { NODE_EXTRA_CA_CERTS: this.#settings.trusts.file } : {}),
        ...(this.#settings.disk ? { TAKO_DISK_RESERVE_MB: MORE_ROOM_THAN_ANY_DISK_HAS_MB } : {}),
        ...(pageFolder ? { TAKO_STATIC_DIR: pageFolder } : {}),
        ...(this.#settings.givesUpAFrozenPageAfterMs ? { TAKO_BROWSER_SILENCE_MS: String(this.#settings.givesUpAFrozenPageAfterMs) } : {}),
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
      },
    });
    this.#server = server;
    for (const output of [server.stdout, server.stderr]) output.setEncoding("utf8").on("data", (piece: string) => { this.#log += piece; });
    return server;
  }

  async #comesUp(): Promise<void> {
    await this.#isUp(this.#starts());
  }

  async #isUp(server: ChildProcess): Promise<void> {
    const died = once(server, "exit").then(([code, signal]) => { throw new Error(`the server ended before it was ready: ${signal ?? code}\n${this.#log.slice(-END_OF_LOG)}`); });
    await withinTimeLeft("the server is ready", Promise.race([this.#ready(this.address), died]));
    await this.#live.open(this.address);
  }

  async #goesDown(signal: "SIGTERM" | "SIGKILL"): Promise<void> {
    const server = this.#server!;
    this.#server = undefined;
    this.#live.close();
    const isAlreadyDown = server.exitCode !== null || server.signalCode !== null;
    if (isAlreadyDown) return;
    if (this.#settings.installed || this.#settings.botsLeaveProgramsRunning) this.#family.push(...familyOf(server.pid!));
    server.kill(signal);
    await once(server, "exit");
  }

  async #ready(url: string): Promise<void> {
    for (;;) {
      const health = await fetch(`${url}/api/health`).then((response) => response.json() as Promise<{ app?: string }>, () => undefined);
      if (health?.app === "tako") return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

function startsTodaysVersionOnce(): void {
  const tako = new Tako({ permissionMode: "full" });
  beforeAll(async () => {
    startTimeLeft();
    await tako.starts();
  });
  beforeAll(() => tako.ends());
}

export function takoForThisFile(settings: TakoSettings, isMadeReady?: (tako: Tako) => Promise<void>): Tako {
  const tako = new Tako(settings);
  if (settings.startsAs) startsTodaysVersionOnce();
  if (settings.botsHaveABrowser) beforeAll(startsChromeOnce, LONGEST_FIRST_START_OF_CHROME_MS);
  beforeAll(async () => {
    startTimeLeft();
    await tako.starts();
    await isMadeReady?.(tako);
  });
  afterAll(() => tako.ends());
  return tako;
}

export function takoForThisTest(settings: TakoSettings): Tako {
  const tako = new Tako(settings);
  onTestFinished(() => tako.ends());
  return tako;
}
