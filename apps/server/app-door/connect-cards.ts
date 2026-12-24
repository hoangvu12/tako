import { randomUUID } from "node:crypto";

import type { AppListing, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { ConnectorCardData } from "../../../packages/shared/connector-card.ts";
import { connectorCardDescription, connectorCardText } from "../connector-card-text.ts";
import type { Message, Store } from "../store.ts";

export interface ConnectRequest {
  app: AppListing;
  name?: string;
  account?: ConnectedAccount;
}

export interface ConnectCardDeps {
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage">;
  accounts(): Promise<ConnectedAccount[]>;
  language(threadId: string): string | undefined;
  waitingThreads(): Iterable<string>;
  resumeIfAllConnected(threadId: string, resumeKey: string): unknown;
}

const same = (a: string | undefined, b: string | undefined): boolean => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

type ConnectMessage = Message & { connector: ConnectorCardData };

const newestFirst = (one: ConnectedAccount, other: ConnectedAccount) => other.connectedAt - one.connectedAt;

const signsBackIn = ({ at, connector }: ConnectMessage, account: ConnectedAccount, accounts: readonly ConnectedAccount[]) =>
  accounts.some(({ id }) => id === connector.account) ? account.id === connector.account : account.connectedAt > at;

function accountFor(message: ConnectMessage, accounts: readonly ConnectedAccount[]): ConnectedAccount | undefined {
  const { connector: card } = message;
  return [...accounts].sort(newestFirst).find((account) => account.app === card.slug && !account.needsReconnect
    && (!card.account || signsBackIn(message, account, accounts)) && (!card.alias || same(account.label, card.alias) || same(account.identity, card.alias)));
}

const isWaiting = (message: Message): message is ConnectMessage => {
  const card = message.kind === "connector" ? message.connector : undefined;
  return Boolean(card && card.source !== "mcp" && card.status !== "connected" && !card.dismissed && !card.superseded);
};

export function createConnectCards({ store, accounts, language, waitingThreads, resumeIfAllConnected }: ConnectCardDeps) {
  return {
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

    async connected(app: string): Promise<void> {
      const now = await accounts();
      for (const threadId of waitingThreads()) {
        const keys = new Set<string>();
        for (const message of store.messagesFor(threadId)) {
          if (!isWaiting(message) || message.connector.slug !== app) continue;
          const account = accountFor(message, now);
          if (!account) continue;
          store.patchMessage(threadId, message.id, { connector: { ...message.connector, status: "connected", connectedAs: account.label, error: undefined } });
          keys.add(message.connector.resumeKey);
        }
        for (const key of keys) resumeIfAllConnected(threadId, key);
      }
    },
  };
}

export type ConnectCards = ReturnType<typeof createConnectCards>;
