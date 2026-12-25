// The person's mailboxes with their passwords, sealed under a key of their own (a 0600 file beside the store), so they
// rest encrypted on a desktop and on a Cloud home alike. No route, card,
// bot or log ever gets a password back; the box hides the data folder, so no bot's shell can open these files.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { listChanged } from "../list-changes.ts";
import { forgetKept, keptSchema, type KeptIn } from "../home/kept-values.ts";
import { writeFileAtomic } from "../atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "../browser-sites.ts";

export const EMAIL_FILE = "email.json.enc";
export const EMAIL_KEY_FILE = "email-key";

const serverSchema = z.object({ host: z.string().min(1).max(253), port: z.number().int().min(1).max(65_535), secure: z.boolean() });
const accountSchema = z.object({
  address: z.string().min(3).max(320),
  username: z.string().min(1).max(320),
  password: z.string().min(1).max(4_096),
  imap: serverSchema,
  smtp: serverSchema.optional(),
  connectedAt: z.number(),
  problem: z.string().max(400).optional(),
  connectedOn: z.object({ id: z.string(), name: z.string() }).optional(),
});
export const mailboxesFile = z.object({ version: z.literal(1), accounts: z.array(accountSchema), kept: z.array(keptSchema(accountSchema)).default([]) });

export type EmailServer = z.infer<typeof serverSchema>;
/** One mailbox with its password. Server-only. */
export type EmailAccount = z.infer<typeof accountSchema>;
export type MailboxesFile = z.infer<typeof mailboxesFile>;

const EMPTY: MailboxesFile = { version: 1, accounts: [], kept: [] };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class EmailStore {
  private readonly file: string;
  private readonly keyFile: string;
  private cache: MailboxesFile | null = null;
  private unreadable = false;

  constructor(dataDir: string) {
    this.file = join(dataDir, EMAIL_FILE);
    this.keyFile = join(dataDir, EMAIL_KEY_FILE);
  }

  private key(create: boolean): string | null {
    try {
      const existing = readFileSync(this.keyFile, "utf8").trim();
      if (/^[0-9a-f]{64}$/u.test(existing)) return existing;
    } catch {}
    if (!create) return null;
    const key = randomBytes(32).toString("hex");
    mkdirSync(join(this.keyFile, ".."), { recursive: true });
    writeFileAtomic(this.keyFile, `${key}\n`, { mode: 0o600 });
    return key;
  }

  private read(): MailboxesFile {
    if (this.cache) return this.cache;
    if (!existsSync(this.file)) return (this.cache = EMPTY);
    try {
      const key = this.key(false);
      if (!key) throw new Error("missing key");
      this.cache = mailboxesFile.parse(JSON.parse(decryptBrowserState(readFileSync(this.file), key)));
      this.unreadable = false;
      return this.cache;
    } catch {
      // Never log an unreadable file's contents.
      if (!this.unreadable) console.warn("Email: the saved mailboxes could not be opened; connect them again");
      this.unreadable = true;
      return EMPTY;
    }
  }

  private write(value: unknown): void {
    const parsed = mailboxesFile.parse(value);
    if (this.unreadable) renameSync(this.file, `${this.file}.unreadable-${Date.now()}`);
    this.unreadable = false;
    this.cache = parsed;
    if (parsed.accounts.length || parsed.kept.length) {
      const key = this.key(true)!;
      mkdirSync(join(this.file, ".."), { recursive: true });
      writeFileAtomic(this.file, encryptBrowserState(JSON.stringify(parsed), key), { mode: 0o600 });
    } else rmSync(this.file, { force: true });
    listChanged("mailboxes");
  }

  exportAll(): MailboxesFile {
    const all = this.read();
    if (this.unreadable) throw new Error("The saved mailboxes could not be opened.");
    return all;
  }

  importAll(value: unknown): void {
    this.write(value);
  }

  readonly kept: KeptIn = {
    list: () => this.read().kept.map(({ id, value, from, at }) => ({ id, of: "mailbox", name: value.address, entry: value.address, from, at })),
    use: (id) => {
      const { connectedOn: _elsewhere, ...account } = this.read().kept.find((one) => one.id === id)!.value;
      const others = this.list().filter((other) => !same(other.address, account.address));
      this.write({ version: 1, accounts: [...others, { ...account, connectedAt: Date.now() }], kept: forgetKept(this.read().kept, id) });
    },
    remove: (id) => this.write({ ...this.read(), kept: forgetKept(this.read().kept, id) }),
  };

  list(): readonly EmailAccount[] {
    return this.read().accounts;
  }

  get(address: string): EmailAccount | null {
    return this.list().find((account) => same(account.address, address)) ?? null;
  }

  /** Adds a mailbox, or replaces the one at that address. */
  put(account: EmailAccount): void {
    this.write({ ...this.read(), accounts: [...this.list().filter((other) => !same(other.address, account.address)), account] });
  }

  remove(address: string): boolean {
    const kept = this.list().filter((account) => !same(account.address, address));
    if (kept.length === this.list().length) return false;
    this.write({ version: 1, accounts: kept, kept: this.read().kept.filter(({ value }) => !same(value.address, address)) });
    return true;
  }

  /** Says the password stopped working, only while it is still the one that failed. */
  markProblem(address: string, password: string, problem: string | undefined): void {
    const current = this.get(address);
    if (!current || current.password !== password || current.problem === problem) return;
    const { problem: _problem, ...rest } = current;
    this.put({ ...rest, ...(problem ? { problem } : {}) });
  }

  /** The passwords, for secret redaction. */
  secretValues(): string[] {
    return [...this.list(), ...this.read().kept.map(({ value }) => value)].map((account) => account.password);
  }
}
