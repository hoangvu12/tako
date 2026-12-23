import { randomUUID } from "node:crypto";

import type { AppListing, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { ConnectorCardData } from "../../../packages/shared/connector-card.ts";
import { connectorCardDescription, connectorCardText } from "../connector-card-text.ts";
import type { Message, Store } from "../store.ts";

export interface ConnectRequest {
  app: AppListing;
  /** What the person should call the account, when it is one beside those already connected. */
  name?: string;
  /** The account to sign in to again. */
  account?: ConnectedAccount;
}

export interface ConnectCardDeps {
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage">;
  accounts(): Promise<ConnectedAccount[]>;
  language(threadId: string): string | undefined;
  /** The conversations a card may still wait in. */
  threads(): Iterable<string>;
  /** Carries on with what waited for these cards, once every one of them is connected. */
  resume(threadId: string, resumeKey: string): unknown;
}

const same = (a: string | undefined, b: string | undefined): boolean => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** Whether the account this card asks for is there. */
export function cardConnected(card: ConnectorCardData, accounts: readonly ConnectedAccount[]): boolean {
  return accounts.some((account) => account.app === card.slug && !account.needsReconnect
    && (!card.account || account.id === card.account) && (!card.alias || same(account.label, card.alias) || same(account.identity, card.alias)));
}

const isWaiting = (message: Message): message is Message & { connector: ConnectorCardData } => {
  const card = message.kind === "connector" ? message.connector : undefined;
  return Boolean(card && card.source !== "mcp" && card.status !== "connected" && !card.dismissed && !card.superseded);
};

export function createConnectCards({ store, accounts, language, threads, resume }: ConnectCardDeps) {
  return {
    /** One card per request; together they carry the bot on once all are connected. A card already open for the same account is used again. */
    show(threadId: string, requests: readonly ConnectRequest[]): string[] {
      const resumeKey = randomUUID();
      const spoken = language(threadId);
      return requests.map(({ app, name, account }) => {
        const open = store.messagesFor(threadId).find((message) => isWaiting(message) && !message.connector.stopped
          && message.connector.slug === app.id && same(message.connector.alias, name) && message.connector.account === account?.id);
        if (open?.connector) {
          store.patchMessage(threadId, open.id, { connector: { ...open.connector, resumeKey } });
          return open.id;
        }
        return store.appendMessage(threadId, {
          role: "bot", kind: "connector", text: connectorCardText(app.label, name ?? account?.label, spoken),
          connector: {
            slug: app.id, label: app.label, description: connectorCardDescription(app.label, name ?? account?.label, spoken), status: "required", resumeKey,
            ...(name ? { alias: name } : {}), ...(account ? { account: account.id } : {}),
          },
        }).id;
      });
    },

    /** An account of this app was connected, here or on another device. */
    async connected(app: string): Promise<void> {
      const now = await accounts();
      for (const threadId of threads()) {
        const keys = new Set<string>();
        for (const message of store.messagesFor(threadId)) {
          if (!isWaiting(message) || message.connector.slug !== app || !cardConnected(message.connector, now)) continue;
          store.patchMessage(threadId, message.id, { connector: { ...message.connector, status: "connected", error: undefined } });
          keys.add(message.connector.resumeKey);
        }
        for (const key of keys) resume(threadId, key);
      }
    },
  };
}

export type ConnectCards = ReturnType<typeof createConnectCards>;
