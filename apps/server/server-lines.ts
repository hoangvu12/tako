import en from "../web/src/locales/en.json" with { type: "json" };
import type { SettingLabel } from "../../packages/shared/app-settings-list.ts";
import type { PlaceLabel } from "../../packages/shared/app-places.ts";
import type { ActionLabel } from "./action-catalog/labels.ts";
import { byLanguage } from "./language.ts";

export type AppText = keyof typeof en;
export type ServerLineKey = Extract<AppText, `server.${string}` | PlaceLabel | SettingLabel | ActionLabel>;
type Pack = Partial<Record<string, string>>;

const ENGLISH: Pack = en;
const packs: { en: Pack } & Record<string, Pack> = { en: ENGLISH };

export function addServerLinePacks(more: Readonly<Record<string, Pack>>): void {
  Object.assign(packs, more, { en: ENGLISH });
}

export function serverLine(language: string | undefined, key: ServerLineKey, params?: Readonly<Record<string, string | number>>): string {
  const template = byLanguage(packs, language)[key] ?? ENGLISH[key] ?? key;
  return params ? template.replace(/\{(\w+)\}/g, (match, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : match)) : template;
}

export function hasServerLine(language: string | undefined, key: ServerLineKey): boolean {
  return byLanguage(packs, language)[key] !== undefined;
}

const escaped = (text: string) => text.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
const matchers = new Map<string, RegExp>();
function matcherOf(template: string): RegExp {
  let matcher = matchers.get(template);
  if (!matcher) {
    matcher = new RegExp(["^", template.split(/\{\w+\}/).map(escaped).join("[\\s\\S]+"), "$"].join(""));
    matchers.set(template, matcher);
  }
  return matcher;
}

export function isServerLine(key: ServerLineKey, text: string): boolean {
  return Object.values(packs).some((pack) => {
    const template = pack[key];
    return template !== undefined && matcherOf(template).test(text);
  });
}

let languageOf: (threadId: string) => string | undefined = () => undefined;
export function setConversationLanguage(resolver: (threadId: string) => string | undefined): void {
  languageOf = resolver;
}
export const conversationLanguage = (threadId: string): string | undefined => languageOf(threadId);

export type LineLanguage = (person?: string) => string | undefined;
