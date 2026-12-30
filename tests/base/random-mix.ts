import { randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import type { Turn } from "./pretend-ai.ts";
import { pathTo, type PretendPage } from "./pretend-page.ts";
import { PretendService } from "./pretend-service.ts";
import type { Tako } from "./tako.ts";
import { withinTimeLeft } from "./time-left.ts";
import { onRedTell } from "./witness.ts";

interface Line {
  number: number;
  bot: WireBot;
  way: string;
  stands: boolean;
  needsNoAnswer: boolean;
  isForgottenSince: number;
}
interface Window { name: string; page: PretendPage; isOnline: boolean }
interface Waiting { queueId: string; text: string }
interface Overview { bots: WireBot[]; botQueuedMessages: Record<string, Waiting[]> }

const NAMES = ["Mia", "Ben"];
const NEVER = Number.POSITIVE_INFINITY, WHATEVER_IS_SAID = "";
const linesIn = (text: string) => [...new Set([...text.matchAll(/Line (\d+)\./g)].map(([, number]) => Number(number)))];
const inShort = (path: WireMessage[]) => path.filter(({ kind }) => kind !== "digest").map(({ role, kind, text, tool }) => (role === "user" ? `(${linesIn(text ?? "").join()})` : text ?? tool?.name ?? kind)).join(" · ");
const shownIn = (path: WireMessage[]) => path.filter(({ role }) => role === "user").flatMap(({ text }) => linesIn(text ?? ""));
const answeredIn = ({ role, text }: WireMessage) => role === "bot" && text?.startsWith("I read ") ? text.match(/\d+/g)?.map(Number) ?? [] : [];
const saysWhyNot = ({ tool }: WireMessage) => /^(error|notice|stopped):/.test(tool?.name ?? "");

class Chance {
  #state: number;

  constructor(startingNumber: number) {
    this.#state = startingNumber;
  }

  below(limit: number): number {
    this.#state = (this.#state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296) * limit);
  }

  oneOf<One>(all: readonly One[]): One {
    return all[this.below(all.length)]!;
  }
}

export class RandomMix {
  readonly #tako: Tako;
  readonly #startingNumber: number;
  readonly #chance: Chance;
  readonly #happened: string[] = [];
  readonly #lines: Line[] = [];
  readonly #resets: Line[][] = [];
  readonly #given: { bot: string; lines: number[] }[] = [];
  readonly #windows: Window[] = [];
  readonly #inTheMiddle = new Map<string, () => void>();
  #bots: WireBot[] = [];
  #mayGoOn = Promise.withResolvers<void>();
  #staysInTheMiddle = false;

  readonly #steps = {
    "a line": () => this.#says(),
    "two lines put behind the work": () => this.#putsTwoBehindTheWork(this.#chance.oneOf(this.#bots)),
    "a line with a file": () => this.#saysWithAFile(),
    "two lines at once": () => this.#saysTwoAtOnce(),
    "a line sent twice": () => this.#saysTheSameTwice(),
    "a waiting line taken back": () => this.#takesBack(),
    "a waiting line sent now": () => this.#sendsNow(),
    "an edit": () => this.#edits(),
    "a deletion": () => this.#deletesFromHereDown(),
    "a stop": () => this.#stops(),
    "a stop and a line at once": () => this.#stopsAndSays(),
    "a reset": () => this.#resetsTheChat(),
    "a page loses its line": () => this.#losesItsLine(),
    "a page has its line back": () => this.#hasItsLineBack(),
    "a page is closed and opened": () => this.#isClosedAndOpened(),
    "the bots stay in the middle": async () => this.#keepsTheBotsInTheMiddle(),
    "the bots go on": async () => this.#letsTheBotsGoOn(),
    "a bot has time to finish": () => this.#isFree(this.#chance.oneOf(this.#bots)),
  };

  constructor(tako: Tako, startingNumber: number) {
    this.#tako = tako;
    this.#startingNumber = startingNumber;
    this.#chance = new Chance(startingNumber);
    this.#mayGoOn.resolve();
    onRedTell(() => `The random mix ${startingNumber} did:\n${this.#happened.join("\n")}`);
  }

  async begins(): Promise<void> {
    await this.#tako.person.adds(new PretendService("desk", { look: "reads" }));
    for (const name of NAMES) this.#bots.push(await this.#tako.person.makesBot(name, { [WHATEVER_IS_SAID]: (turn) => this.#reads(name, turn) }));
    for (const name of ["the first page", "the second page"]) this.#windows.push({ name, page: await this.#tako.person.opensAPretendPage(), isOnline: true });
  }

  async does(steps: number): Promise<void> {
    for (let left = steps; left > 0; left -= 1) {
      const [what, happens] = this.#chance.oneOf(Object.entries(this.#steps));
      this.#happened.push(`* ${what}`);
      await happens();
    }
  }

  async isCutInTheMiddle(cut: "a crash" | "off and on"): Promise<void> {
    for (const window of this.#windows) await this.#isOnline(window);
    for (const bot of this.#bots) await this.#isFree(bot);
    this.#keepsTheBotsInTheMiddle();
    const isInTheMiddle = NAMES.map(async (name) => { await new Promise<void>((resolve) => this.#inTheMiddle.set(name, resolve)); });
    for (const bot of this.#bots) await this.#says(undefined, bot);
    await withinTimeLeft("both bots are in the middle", Promise.all(isInTheMiddle));
    this.#happened.push(`* ${cut}`);
    const toldBefore = await Promise.all(this.#bots.map((bot) => this.#toldOfACut(bot)));
    const saysMeanwhile = this.#says();
    await (cut === "a crash" ? this.#tako.isKilledAndStartsAgain() : this.#tako.isSwitchedOffAndOn());
    await saysMeanwhile;
    this.#letsTheBotsGoOn();
    for (const [index, bot] of this.#bots.entries()) {
      await this.#tako.person.findsOut(`the cut work of ${bot.name} is taken up again`, async () => expect(await this.#toldOfACut(bot)).toBeGreaterThan(toldBefore[index]!));
      await this.#isFree(bot);
    }
    for (const { page } of this.#windows) await page.isOnline();
  }

  async comesToRest(): Promise<void> {
    this.#letsTheBotsGoOn();
    for (const window of this.#windows) await this.#isOnline(window);
    for (const bot of this.#bots) await this.#isFree(bot);
    for (const bot of this.#bots) await this.#says(undefined, bot);
    for (const bot of this.#bots) await this.#isFree(bot);
  }

  async eachStandsOnce(): Promise<void> {
    await this.#forEachChat("each line stands once", (bot, path) => {
      const shown = shownIn(path);
      expect([...shown].sort((one, other) => one - other), `lines in the chat with ${bot.name}`).toEqual(this.#standing(bot).map(({ number }) => number));
    });
  }

  async standInOrder(): Promise<void> {
    await this.#forEachChat("the lines stand in order", (bot, path) => {
      const shown = shownIn(path);
      for (const way of new Set(this.#lines.map((line) => line.way))) {
        const sentThisWay = shown.filter((number) => this.#lines.find((line) => line.number === number)!.way === way);
        expect(sentThisWay, `lines to ${bot.name} from ${way}`).toEqual([...sentThisWay].sort((one, other) => one - other));
      }
    });
  }

  async eachIsAnsweredOnce(): Promise<void> {
    await this.#forEachChat("each line is answered once", (bot, path) => {
      for (const { number, needsNoAnswer } of this.#standing(bot)) {
        const answers = path.filter((message) => answeredIn(message).includes(number)).length;
        const isAccountedFor = answers === 1 || (answers === 0 && (needsNoAnswer || this.#isSaidToBeUnanswered(number, path)));
        expect(isAccountedFor, `line ${number} to ${bot.name} has ${answers} answers`).toBe(true);
      }
    });
  }

  async nothingGoneIsGivenAgain(): Promise<void> {
    for (const { bot, lines } of this.#given) {
      const newest = Math.max(...lines);
      const cameBack = this.#lines.filter(({ number, isForgottenSince }) => lines.includes(number) && isForgottenSince <= newest).map(({ number }) => number);
      expect(cameBack, `lines that came back to ${bot} with line ${newest}`).toEqual([]);
    }
  }

  async everyPageShowsTheSame(): Promise<void> {
    const openedNew = { name: "a page opened new", page: await this.#tako.person.opensAPretendPage() };
    await this.#forEachChat("every page shows what the server has", (bot, path) => {
      for (const { name, page } of [...this.#windows, openedNew]) expect(page.shows(bot), `${name}, the chat with ${bot.name}`).toEqual(path);
    });
  }

  async #reads(name: string, turn: Turn): Promise<string> {
    this.#given.push({ bot: name, lines: linesIn(turn.knows) });
    await turn.uses("look", {});
    this.#given.push({ bot: name, lines: linesIn(turn.knows) });
    this.#inTheMiddle.get(name)?.();
    await this.#mayGoOn.promise;
    return `I read ${linesIn(turn.heard).join(", ") || "nothing new"}.`;
  }

  async #says(followUp?: "queue", bot = this.#chance.oneOf(this.#bots)): Promise<void> {
    const { name, page } = this.#chance.oneOf(followUp ? this.#windows.filter(({ isOnline }) => isOnline) : this.#windows) ?? this.#windows[0]!;
    const { number, text } = this.#writes(bot, followUp ? `${name}, behind the work` : name);
    await page.sends(bot, text, this.#nameOf(number), followUp);
  }

  async #putsTwoBehindTheWork(bot: WireBot): Promise<void> {
    this.#keepsTheBotsInTheMiddle();
    await this.#says(undefined, bot);
    for (const followUp of ["queue", "queue"] as const) await this.#says(followUp, bot);
  }

  async #saysWithAFile(): Promise<void> {
    const window = this.#chance.oneOf(this.#windows), bot = this.#chance.oneOf(this.#bots);
    await this.#isOnline(window);
    const { number, text } = this.#writes(bot, window.name);
    const { path, name } = await this.#tako.person.asks<{ path: string; name: string }>("POST", `/api/files?name=list.txt&uploadId=${randomUUID()}`, { eggs: 12 });
    await window.page.sends(bot, `${text}\n\n<attached-file path="${path}" name="${name}"/>`, this.#nameOf(number));
  }

  async #saysTwoAtOnce(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots);
    await Promise.all(this.#windows.map(async ({ name, page }) => {
      const { number, text } = this.#writes(bot, name);
      await page.sends(bot, text, this.#nameOf(number));
    }));
  }

  async #saysTheSameTwice(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots), { number, text } = this.#writes(bot, "a page that sends twice");
    const sends = () => this.#tako.person.asks("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, sendId: this.#nameOf(number) });
    if (this.#chance.below(2)) await Promise.all([sends(), sends()]);
    else for (const send of [sends, sends]) await send();
  }

  async #takesBack(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots), waiting = await this.#oneWaitingFor(bot);
    if (!waiting) return;
    const isBack = await this.#isDone("DELETE", `/api/bots/${bot.id}/queue/${waiting.queueId}`, { threadId: bot.threadId });
    if (isBack) this.#isGone(this.#lines.filter(({ number }) => number === waiting.number));
  }

  async #sendsNow(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots), waiting = await this.#oneWaitingFor(bot);
    if (waiting) await this.#isDone("POST", `/api/bots/${bot.id}/queue/${waiting.queueId}/steer`, { threadId: bot.threadId });
  }

  async #edits(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots), { chosen } = await this.#choosesALine(bot, 0);
    if (!chosen) return;
    this.#isGoneFrom(chosen);
    const { number, text } = this.#writes(bot, "an edit");
    await this.#tako.person.asks("POST", `/api/bots/${bot.id}/messages/${chosen.message.id}/edit`, { threadId: bot.threadId, text, sendId: this.#nameOf(number) });
  }

  async #deletesFromHereDown(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots), { chosen } = await this.#choosesALine(bot, 1);
    if (!chosen) return;
    await this.#tako.person.asks("POST", `/api/bots/${bot.id}/messages/${chosen.message.id}/truncate`, { threadId: bot.threadId });
    this.#isGoneFrom(chosen);
    const path = await this.#pathOf(bot);
    for (const line of this.#standing(bot)) line.needsNoAnswer ||= !path.some((message) => answeredIn(message).includes(line.number));
  }

  async #stops(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots);
    await this.#tako.person.asks("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  }

  async #stopsAndSays(): Promise<void> {
    await Promise.all([this.#stops(), this.#says()]);
  }

  async #resetsTheChat(): Promise<void> {
    const bot = this.#chance.oneOf(this.#bots);
    await this.#isFree(bot);
    const shown = shownIn(await this.#pathOf(bot));
    const forgot = this.#standing(bot).filter(({ number, isForgottenSince }) => shown.includes(number) && isForgottenSince === NEVER);
    await this.#tako.person.asks("POST", `/api/bots/${bot.id}/clear`, { threadId: bot.threadId });
    for (const line of forgot) line.isForgottenSince = this.#nextNumber();
    this.#resets.push(forgot);
    this.#happened.push(`  ${bot.name} forgets: ${forgot.map(({ number }) => number).join(", ")}`);
  }

  async #losesItsLine(): Promise<void> {
    const window = this.#chance.oneOf(this.#windows);
    window.page.isOffline();
    window.isOnline = false;
    await this.#saysTheSameTwice();
  }

  async #hasItsLineBack(): Promise<void> {
    await this.#isOnline(this.#chance.oneOf(this.#windows));
  }

  async #isClosedAndOpened(): Promise<void> {
    const window = this.#chance.oneOf(this.#windows);
    await this.#isOnline(window);
    window.page.isOffline();
    window.page = await this.#tako.person.opensAPretendPage();
  }

  #keepsTheBotsInTheMiddle(): void {
    if (this.#staysInTheMiddle) return;
    this.#staysInTheMiddle = true;
    this.#mayGoOn = Promise.withResolvers();
  }

  #letsTheBotsGoOn(): void {
    this.#staysInTheMiddle = false;
    this.#mayGoOn.resolve();
  }

  async #isOnline(window: Window): Promise<void> {
    if (window.isOnline) return;
    await window.page.isOnline();
    window.isOnline = true;
  }

  async #isFree(bot: WireBot): Promise<void> {
    this.#letsTheBotsGoOn();
    await this.#tako.person.findsOut(`${bot.name} is free and no line waits`, async () => {
      const { bots, botQueuedMessages } = await this.#overview();
      expect({ busy: bots.find(({ id }) => id === bot.id)!.busy ?? false, waiting: botQueuedMessages[bot.threadId] ?? [] }).toEqual({ busy: false, waiting: [] });
    });
  }

  #writes(bot: WireBot, way: string): { number: number; text: string } {
    const number = this.#nextNumber();
    this.#lines.push({ number, bot, way, stands: true, needsNoAnswer: false, isForgottenSince: NEVER });
    this.#happened.push(`  line ${number} to ${bot.name} from ${way}`);
    return { number, text: `Line ${number}.` };
  }

  #nextNumber(): number {
    return this.#lines.length + 1;
  }

  #nameOf(number: number): string {
    return `random-mix-${this.#startingNumber}-line-${number}`;
  }

  #standing(bot: WireBot): Line[] {
    return this.#lines.filter((line) => line.stands && line.bot === bot);
  }

  #isGone(lines: Line[]): void {
    for (const line of lines) {
      line.stands = false;
      line.isForgottenSince = Math.min(line.isForgottenSince, this.#nextNumber());
    }
    this.#happened.push(`  gone: ${lines.map(({ number }) => number).join(", ")}`);
  }

  #isGoneFrom({ above, line, below }: { above: Line[]; line: Line; below: Line[] }): void {
    const undoneReset = this.#resets.find((forgot) => forgot.includes(line));
    for (const one of above) if (undoneReset?.includes(one)) one.isForgottenSince = NEVER;
    this.#isGone([line, ...below]);
  }

  async #choosesALine(bot: WireBot, first: number): Promise<{ chosen?: { message: WireMessage; above: Line[]; line: Line; below: Line[] } }> {
    await this.#isFree(bot);
    const written = (await this.#pathOf(bot)).filter(({ role, text }) => role === "user" && linesIn(text ?? "").length > 0);
    if (written.length <= first) return {};
    const at = first + this.#chance.below(written.length - first);
    const lines = written.map(({ text }) => this.#lines[linesIn(text!)[0]! - 1]!);
    return { chosen: { message: written[at]!, above: lines.slice(0, at), line: lines[at]!, below: lines.slice(at + 1) } };
  }

  async #oneWaitingFor(bot: WireBot): Promise<{ queueId: string; number: number } | undefined> {
    const waiting = async () => (await this.#overview()).botQueuedMessages[bot.threadId] ?? [];
    if ((await waiting()).length === 0) {
      await this.#putsTwoBehindTheWork(bot);
    }
    const one = this.#chance.oneOf(await waiting());
    return one && { queueId: one.queueId, number: linesIn(one.text)[0]! };
  }

  async #isDone(method: string, address: string, body: unknown): Promise<boolean> {
    return await this.#tako.person.asks(method, address, body).then(() => true, (error: Error) => {
      const alreadyRead = / was answered with 4(04|09|10): /.test(error.message);
      if (alreadyRead) {
        this.#happened.push(`  refused: ${error.message}`);
        return false;
      }
      throw error;
    });
  }

  #isSaidToBeUnanswered(number: number, path: WireMessage[]): boolean {
    return path.slice(path.findIndex(({ role, text }) => role === "user" && linesIn(text ?? "").includes(number))).some(saysWhyNot);
  }

  async #toldOfACut(bot: WireBot): Promise<number> {
    return (await this.#pathOf(bot)).filter(({ tool }) => /restart/.test(tool?.name ?? "")).length;
  }

  async #forEachChat(what: string, checks: (bot: WireBot, path: WireMessage[]) => void): Promise<void> {
    await this.#tako.person.findsOut(what, async () => {
      for (const bot of this.#bots) {
        const path = await this.#pathOf(bot);
        try {
          checks(bot, path);
        } catch (error) {
          throw new Error(`${(error as Error).message}\nThe chat with ${bot.name}: ${inShort(path)}`, { cause: error });
        }
      }
    });
  }

  async #pathOf(bot: WireBot): Promise<WireMessage[]> {
    const { messages, activeLeafId } = await this.#tako.person.wholeChat(bot.threadId);
    return pathTo(activeLeafId, new Map(messages.map((message) => [message.id, message])));
  }

  async #overview(): Promise<Overview> {
    return await this.#tako.person.asks("GET", "/api/bots?messages=0");
  }
}
