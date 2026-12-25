// Token apps' credentials, sealed under a key of their own (a 0600 file beside the store), like the email store.
// Security: no route, card, bot or log gets a token back; the box hides the data folder from every bot's shell.
import { z } from "zod";

import { listChanged } from "../list-changes.ts";
import { TOKEN_APPS, type TokenAccountView, type TokenAppId } from "../../../packages/shared/app-tokens.ts";
import { SealedFile } from "../sealed-file.ts";

export const APP_TOKENS_FILE = "app-tokens.json.enc";
export const APP_TOKENS_KEY_FILE = "app-tokens-key";
export const MAX_TOKEN_ACCOUNTS = 40;

const appIds = TOKEN_APPS.map((app) => app.id) as [TokenAppId, ...TokenAppId[]];
const accountSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{16}$/u),
  app: z.enum(appIds),
  label: z.string().min(1).max(120),
  server: z.string().min(1).max(32),
  fields: z.record(z.string(), z.string().max(4_096)),
  /** api apps: the bearer dusk bot's own MCP endpoint asks of the server entry. */
  mcpKey: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  /** Unix ms when `fields.token` stops working; a device sign-in refreshes it before then. */
  expiresAt: z.number().optional(),
  via: z.enum(["token", "device"]),
  connectedAt: z.number(),
  /** The app refused this sign-in (expired, revoked or a dead refresh token); only a reconnect helps. */
  needsReconnect: z.literal(true).optional(),
});
const fileSchema = z.object({ version: z.literal(1), accounts: z.array(accountSchema).max(MAX_TOKEN_ACCOUNTS) });

export type TokenAccount = z.infer<typeof accountSchema>;
type StoreFile = z.infer<typeof fileSchema>;
const EMPTY: StoreFile = { version: 1, accounts: [] };

export const accountView = (account: TokenAccount): TokenAccountView => ({
  id: account.id, app: account.app, label: account.label, server: account.server, via: account.via,
  connectedAt: new Date(account.connectedAt).toISOString(),
  ...(account.needsReconnect ? { needsReconnect: true } : {}),
});

export class TokenStore {
  private readonly file: SealedFile<StoreFile>;

  constructor(dataDir: string) {
    this.file = new SealedFile({
      dataDir, file: APP_TOKENS_FILE, key: APP_TOKENS_KEY_FILE, schema: fileSchema, empty: EMPTY,
      warningWithoutContents: "App tokens: the saved tokens could not be opened; connect those apps again",
    });
  }

  private write(accounts: TokenAccount[]): void {
    if (accounts.length) this.file.write({ version: 1, accounts });
    else this.file.remove();
    listChanged("connected-apps");
  }

  list(): readonly TokenAccount[] {
    return this.file.read().accounts;
  }

  get(id: string): TokenAccount | null {
    return this.list().find((account) => account.id === id) ?? null;
  }

  put(account: TokenAccount): void {
    this.write([...this.list().filter((other) => other.id !== account.id), account]);
  }

  remove(id: string): TokenAccount | null {
    const gone = this.get(id);
    if (gone) this.write(this.list().filter((account) => account.id !== id));
    return gone;
  }

  /** Every saved secret, for the transcript scrubber. */
  secretValues(): string[] {
    return this.list().flatMap((account) => [account.fields.token, account.fields.refresh, account.mcpKey]).filter((value): value is string => Boolean(value));
  }
}
