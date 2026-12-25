import { z } from "zod";

import { listChanged } from "../list-changes.ts";
import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import { SavedSecretsUnavailable, type SavedSecretsKey } from "../saved-secrets.ts";
import { SealedFile } from "../sealed-file.ts";

export const APP_ACCOUNTS_FILE = "app-accounts.json.enc";
export const ACCOUNT_ID = /^[a-f0-9]{16}$/u;

const fields = z.record(z.string(), z.unknown());
const signInSchema = z.object({
  package: z.string(),
  clientId: z.string(),
  tokenUrl: z.string(),
  authorizationMethod: z.enum(["HEADER", "BODY"]).optional(),
  tokens: fields,
  expiresAt: z.number().optional(),
});
const accountSchema = z.object({
  id: z.string().regex(ACCOUNT_ID),
  app: z.string().min(1),
  label: z.string().min(1),
  identity: z.string().optional(),
  way: z.enum(["sign-in", "key", "none"]),
  values: fields,
  signIn: signInSchema.optional(),
  connectedAt: z.number(),
  signedInAt: z.number(),
  updatedAt: z.number(),
  needsReconnect: z.literal(true).optional(),
});
const fileSchema = z.object({ version: z.literal(1), accounts: z.array(accountSchema) });

export type AppSignInAccess = z.infer<typeof signInSchema>;
export type StoredAccount = z.infer<typeof accountSchema>;

export const accountView = (account: StoredAccount): ConnectedAccount => ({
  id: account.id, app: account.app, label: account.label, way: account.way, connectedAt: account.connectedAt,
  ...(account.identity ? { identity: account.identity } : {}),
  ...(account.needsReconnect ? { needsReconnect: true } : {}),
});

export class AppAccountStore {
  private readonly file: SealedFile<z.infer<typeof fileSchema>>;
  private readonly changed: () => void;

  constructor({ dataDir, key }: { dataDir: string; key: Pick<SavedSecretsKey, "get"> }, changed: () => void) {
    this.changed = changed;
    const heldKey = () => {
      const held = key.get();
      if (!held) throw new SavedSecretsUnavailable();
      return held;
    };
    this.file = new SealedFile({
      dataDir, file: APP_ACCOUNTS_FILE, key: heldKey, schema: fileSchema, empty: { version: 1, accounts: [] },
      warningWithoutContents: "Connected apps: the saved accounts could not be opened; connect those apps again",
    });
  }

  private write(accounts: StoredAccount[]): void {
    if (accounts.length) this.file.write({ version: 1, accounts });
    else this.file.remove();
    this.changed();
    listChanged("connected-apps");
  }

  list(): readonly StoredAccount[] {
    return this.file.read().accounts;
  }

  get(id: string): StoredAccount | undefined {
    return this.list().find((account) => account.id === id);
  }

  put(account: StoredAccount): void {
    const updatedAt = Math.max(account.updatedAt, (this.get(account.id)?.updatedAt ?? 0) + 1);
    this.write([...this.list().filter((other) => other.id !== account.id), { ...account, updatedAt }]);
  }

  remove(id: string): void {
    if (this.get(id)) this.write(this.list().filter((account) => account.id !== id));
  }

  heldHere(): boolean {
    return this.file.exists();
  }

  exportAll(): z.infer<typeof fileSchema> {
    return this.file.read();
  }

  importAll(value: unknown): void {
    this.write(fileSchema.parse(value).accounts);
  }

  clearHere(): void {
    this.write([]);
  }
}
