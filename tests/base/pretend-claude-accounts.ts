import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withinTimeLeft } from "./time-left.ts";
import { onRedTell } from "./witness.ts";

interface SavedSignIn { accessToken: string; refreshToken: string; expiresAt: number }

const MINUTE = 60_000, LASTS_MS = 8 * 60 * MINUTE, RENEWED_BEFORE_IT_ENDS_MS = 5 * MINUTE;
const THE_COMPUTERS_OWN = "the computer's own account";

const fileIn = (folder: string) => join(folder, ".credentials.json");
const savedIn = (folder: string) => (JSON.parse(readFileSync(fileIn(folder), "utf8")) as { claudeAiOauth: SavedSignIn }).claudeAiOauth;
const saves = (folder: string, signIn: SavedSignIn) => writeFileSync(fileIn(folder), JSON.stringify({ claudeAiOauth: signIn }));

export class PretendClaudeAccounts {
  readonly renewals: string[] = [];
  readonly #folders = new Map<string, string>();
  readonly #signedOut = new Set<string>();
  readonly #renewsWith = new Map<string, string>();
  #keysMade = 0;
  #renewalBegan = Promise.withResolvers<void>();
  #mayRenew = Promise.resolve();

  constructor() {
    onRedTell(() => `The pretend Claude accounts were renewed: ${this.renewals.join(", ") || "never"}`);
  }

  signsIn(account: string, folder: string): void {
    mkdirSync(folder, { recursive: true });
    this.#folders.set(folder, account);
    saves(folder, this.#newSignIn(account));
  }

  isNotSignedInYet(account: string, folder: string): void {
    mkdirSync(folder, { recursive: true });
    this.#folders.set(folder, account);
    this.#signedOut.add(folder);
  }

  codeFor(account: string): string {
    return `pretend-code-of-${account}`;
  }

  takesTheCode(folder: string, code: string | undefined): boolean {
    const account = this.#folders.get(folder) ?? THE_COMPUTERS_OWN;
    if (code !== this.codeFor(account)) return false;
    this.#signedOut.delete(folder);
    this.signsIn(account, folder);
    return true;
  }

  signsOut(folder: string): void {
    rmSync(fileIn(folder), { force: true });
    this.#signedOut.add(folder);
  }

  losesItsSignIn(account: string): void {
    this.signsOut([...this.#folders].find(([, name]) => name === account)![0]);
  }

  get signedOut(): string[] {
    return [...this.#signedOut].map((folder) => this.#folders.get(folder) ?? THE_COMPUTERS_OWN);
  }

  isSignedIn(folder: string): boolean {
    return !this.#signedOut.has(folder);
  }

  signInRunsOutSoon(account: string): void {
    const [folder] = [...this.#folders].find(([, name]) => name === account)!;
    saves(folder, { ...savedIn(folder), expiresAt: Date.now() + MINUTE });
  }

  holdsTheNextRenewal(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#mayRenew = promise;
    this.#renewalBegan = Promise.withResolvers();
    return resolve;
  }

  async beginsToRenew(): Promise<void> {
    await withinTimeLeft("the pretend Claude program begins to renew a sign-in", this.#renewalBegan.promise);
  }

  async startsIn(folder: string): Promise<string> {
    const account = this.#folders.get(folder);
    if (!account || !this.isSignedIn(folder)) return THE_COMPUTERS_OWN;
    const { refreshToken, expiresAt } = savedIn(folder);
    if (expiresAt - Date.now() > RENEWED_BEFORE_IT_ENDS_MS) return account;
    this.#renewalBegan.resolve();
    await this.#mayRenew;
    const wasUsedBefore = this.#renewsWith.get(account) !== refreshToken;
    if (wasUsedBefore) {
      this.renewals.push(`${account}: refused, its key was used before`);
      this.signsOut(folder);
    } else {
      this.renewals.push(account);
      saves(folder, this.#newSignIn(account));
    }
    return account;
  }

  #newSignIn(account: string): SavedSignIn {
    const refreshToken = `pretend-renewal-key-${++this.#keysMade}`;
    this.#renewsWith.set(account, refreshToken);
    return { accessToken: `pretend-access-key-${this.#keysMade}`, refreshToken, expiresAt: Date.now() + LASTS_MS };
  }
}
