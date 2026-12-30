import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createServer, type Server, type TLSSocket } from "node:tls";
import { simpleParser } from "mailparser";
import { onTestFinished } from "vite-plus/test";
import type { PretendCertificate } from "./pretend-certificate.ts";
import { withinTimeLeft } from "./time-left.ts";
import { complain, onRedTell } from "./witness.ts";

export interface MailFile { name: string; content: string }
interface Received { id: string; from: string; subject: string; text: string; file?: MailFile }
interface Sent { to: string[]; subject: string; text: string; answers?: string; files?: MailFile[] }

const LINE_END = "\r\n";

class Caller {
  readonly #socket: TLSSocket;
  readonly #pieces: AsyncIterator<string>;
  #unread = "";

  constructor(socket: TLSSocket) {
    this.#socket = socket;
    this.#pieces = socket.setEncoding("latin1")[Symbol.asyncIterator]() as AsyncIterator<string>;
  }

  says(...lines: string[]): void {
    this.#socket.write(lines.map((line) => line + LINE_END).join(""), "latin1");
  }

  hangsUp(): void {
    this.#socket.destroy();
  }

  async upTo(end: string): Promise<string | undefined> {
    while (!this.#unread.includes(end)) if (!await this.#hearsMore()) return undefined;
    const until = this.#unread.indexOf(end), heard = this.#unread.slice(0, until);
    this.#unread = this.#unread.slice(until + end.length);
    return heard;
  }

  async #hearsMore(): Promise<boolean> {
    const { done, value } = await this.#pieces.next();
    this.#unread += value ?? "";
    return !done;
  }
}

const quoted = (text: string) => `"${text}"`;
const addressOf = (address: string) => `((NIL NIL ${address.split("@").map(quoted).join(" ")}))`;
const literal = (text: string) => `{${text.length}}${LINE_END}${text}`;

export class PretendMailbox {
  readonly address: string;
  readonly sent: Sent[] = [];
  readonly #received: Received[] = [];
  readonly #certificate: PretendCertificate;
  readonly #callers = new Set<TLSSocket>();
  #tookOne = Promise.withResolvers<void>();
  #nextAnswer: "comes" | "is held" | "is lost" = "comes";

  constructor(address: string, certificate: PretendCertificate) {
    this.address = address;
    this.#certificate = certificate;
    onRedTell(() => `The mail server took from ${address}: ${JSON.stringify(this.sent)}`);
  }

  async opens(): Promise<Record<string, unknown>> {
    const local = "127.0.0.1";
    const [imapPort, smtpPort] = await Promise.all([this.#listens((caller) => this.#showsMail(caller)), this.#listens((caller) => this.#takesMail(caller))]);
    return { address: this.address, password: "pretend-password", imapHost: local, imapPort, smtpHost: local, smtpPort };
  }

  receives(letter: Received): void {
    this.#received.push(letter);
  }

  losesItsNextAnswer(): void {
    this.#nextAnswer = "is lost";
  }

  holdsItsNextAnswer(): void {
    this.#nextAnswer = "is held";
  }

  async hasTaken(letters: number): Promise<void> {
    while (this.sent.length < letters) await withinTimeLeft(`the mail server has taken ${letters} letters from ${this.address}`, this.#tookOne.promise);
  }

  async #listens(answers: (caller: Caller) => Promise<void>): Promise<number> {
    const server: Server = createServer({ cert: this.#certificate.cert, key: this.#certificate.key }, (socket) => {
      this.#callers.add(socket);
      socket.on("error", () => {});
      void answers(new Caller(socket)).catch((error: Error) => { if (!socket.destroyed) complain(new Error(`the mail server refused: ${error.message}`)); });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    onTestFinished(() => {
      server.close();
      for (const caller of this.#callers) caller.destroy();
    });
    return (server.address() as AddressInfo).port;
  }

  async #takesMail(caller: Caller): Promise<void> {
    let to: string[] = [];
    caller.says("220 ready");
    for (let line = await caller.upTo(LINE_END); line !== undefined; line = await caller.upTo(LINE_END)) {
      const recipient = /^RCPT TO:<(.+?)>/i.exec(line)?.[1];
      if (/^EHLO /i.test(line)) caller.says("250-pretend", "250 AUTH PLAIN");
      else if (/^AUTH PLAIN /i.test(line)) caller.says("235 welcome");
      else if (/^MAIL FROM:/i.test(line)) caller.says("250 go on");
      else if (recipient) {
        to = [...to, recipient];
        caller.says("250 known");
      } else if (/^DATA$/i.test(line)) {
        caller.says("354 go on");
        const letter = await caller.upTo(`${LINE_END}.${LINE_END}`);
        if (letter === undefined) return;
        await this.#takes(to, letter);
        if (!await this.#mayAnswer()) return void caller.hangsUp();
        caller.says("250 taken");
        to = [];
      } else if (/^QUIT$/i.test(line)) caller.says("221 bye");
      else throw new Error(`it does not know "${line}"`);
    }
  }

  async #takes(to: string[], letter: string): Promise<void> {
    const { subject = "", text = "", inReplyTo, attachments } = await simpleParser(Buffer.from(letter, "latin1"));
    this.sent.push({
      to, subject, text: text.trim(),
      ...(inReplyTo ? { answers: String(inReplyTo) } : {}),
      ...(attachments.length > 0 ? { files: attachments.map(({ filename, content }) => ({ name: String(filename), content: content.toString() })) } : {}),
    });
    this.#tookOne.resolve();
    this.#tookOne = Promise.withResolvers();
  }

  async #mayAnswer(): Promise<boolean> {
    const answer = this.#nextAnswer;
    this.#nextAnswer = "comes";
    if (answer === "is held") await new Promise(() => {});
    return answer === "comes";
  }

  async #showsMail(caller: Caller): Promise<void> {
    caller.says("* OK [CAPABILITY IMAP4rev1] ready");
    for (let line = await caller.upTo(LINE_END); line !== undefined; line = await caller.upTo(LINE_END)) {
      const [, tag, command, rest = ""] = /^(\S+) ((?:UID )?\w+) ?(.*)$/.exec(line)!;
      const done = (what = "done") => caller.says(`${tag} OK ${what}`);
      if (command === "CAPABILITY") caller.says("* CAPABILITY IMAP4rev1");
      else if (command === "LIST") caller.says(rest === '"" ""' ? '* LIST (\\Noselect) "/" ""' : '* LIST () "/" "INBOX"');
      else if (command === "LSUB") caller.says('* LSUB () "/" "INBOX"');
      else if (command === "EXAMINE") caller.says("* FLAGS (\\Seen)", `* ${this.#received.length} EXISTS`, "* OK [UIDVALIDITY 1] valid");
      else if (command === "FETCH" || command === "UID FETCH") this.#shows(rest.split(" ")[0]!, caller);
      else if (command === "LOGOUT") caller.says("* BYE bye");
      else if (command !== "LOGIN") throw new Error(`it does not know "${line}"`);
      done(command === "EXAMINE" ? "[READ-ONLY] open" : undefined);
    }
  }

  #shows(which: string, caller: Caller): void {
    const number = which === "*" ? this.#received.length : Number(which), letter = this.#received[number - 1];
    if (!letter) return;
    const { id, from, subject, text, file } = letter, date = "Mon, 6 May 2030 08:00:00 +0000", border = "pretend-border";
    const headers = [`Message-ID: ${id}`, `From: ${from}`, `To: ${this.address}`, `Subject: ${subject}`, `Date: ${date}`, "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary=${border}`, "", ""].join(LINE_END);
    const parts = [["Content-Type: text/plain", "", text], ...(file ? [["Content-Type: application/octet-stream", `Content-Disposition: attachment; filename=${file.name}`, "", file.content]] : [])];
    const body = [...parts.flatMap((part) => [`--${border}`, ...part]), `--${border}--`, ""].join(LINE_END);
    const envelope = [quoted(date), quoted(subject), addressOf(from), "NIL", "NIL", addressOf(this.address), "NIL", "NIL", "NIL", quoted(id)].join(" ");
    caller.says(`* ${number} FETCH (UID ${number} FLAGS () INTERNALDATE "06-May-2030 08:00:00 +0000" RFC822.SIZE ${headers.length + body.length} ENVELOPE (${envelope}) BODY[HEADER] ${literal(headers)} BODY[] ${literal(headers + body)})`);
  }
}
