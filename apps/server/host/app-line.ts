import type { WireEvent } from "../../../packages/shared/bot-work.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";

export interface AppLine {
  english: string;
  localized: string;
  event: WireEvent;
}

type Explained = Exclude<WireEvent, { kind: "answered-for-you" | "project" }>;
type Params = Readonly<Record<string, string | number>>;

export const appLine = (event: Explained, english: string, localized = english): AppLine =>
  ({ english, localized, event: { ...event, why: redactSecretsInText(localized) } });

export const translatedLine = (event: Explained, language: string | undefined, key: ServerLineKey, params?: Params): AppLine =>
  appLine(event, serverLine(undefined, key, params), serverLine(language, key, params));

export const lineWithoutWhy = (event: Explained, language: string | undefined, key: ServerLineKey, params?: Params): AppLine =>
  ({ english: serverLine(undefined, key, params), localized: serverLine(language, key, params), event });
