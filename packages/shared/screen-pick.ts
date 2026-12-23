import { redactSecretsInText } from "./redact.ts";

export const SCREEN_PICK_LIMITS = { name: 200, address: 2048, words: 4000 } as const;

/** Something on the person's own screen they pointed at, in the words its program gives it. "" is a field it has nothing for. */
export interface ScreenPick {
  source: "screen";
  app: string;
  window: string;
  page: string;
  url: string;
  /** What it is ("button"), or "area" for a box the person dragged. */
  kind: string;
  label: string;
  value: string;
  link: string;
  text: string;
  selection: string;
  /** The file name of the picture of it among the message's attachments; "" when none came along. */
  picture: string;
  number?: number;
}

/** What the person's row keeps of a ScreenPick. */
export type ScreenPickRef = Pick<ScreenPick, "source" | "app" | "label" | "number">;

export const isScreenPick = <T extends object>(pointed: T): pointed is Extract<T, { source: "screen" }> => "source" in pointed;

const AN_ADDRESS = /^(?:[a-z][a-z0-9+.-]*:\/\/|[\w-]+(?:\.[\w-]+)+(?::\d+)?[/?#;])\S*$/i;
const ACCOUNT = /^([a-z][a-z0-9+.-]*:\/\/)[^/?#\\]*@/i;
const PARAMETER = /(^|[?&;])([^=&;#?/]+)=((?:(?!\?[^=&;#?/]+=)[^&;#])*)/g;
const SECRET_NAME = /\b(?:code|sig|pwd|passwd)\b|(?:token|key|secret|signature|credential|session|sess(?:ion)?id|password|auth)s?\b/;

function decoded(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function withoutSecretValues(text: string): string {
  return text.replace(PARAMETER, (whole, before: string, name: string, value: string) => {
    const words = decoded(name).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[^a-z0-9]+/gi, " ").toLowerCase();
    if (SECRET_NAME.test(words)) return `${before}${name}=`;
    const inner = decoded(value), kept = value.includes("%") ? withoutSecretValues(inner) : inner;
    return kept === inner ? whole : `${before}${name}=${encodeURIComponent(kept)}`;
  });
}

function cleanAddress(address: string): string {
  return redactSecretsInText(withoutSecretValues(address.replace(/#.*=.*$/s, "").replace(ACCOUNT, "$1")));
}

const cleanIfAddress = (text: string) => (AN_ADDRESS.test(text) ? cleanAddress(text) : text);
const cleanAddressesIn = (title: string) => title.replace(/\S+/g, cleanIfAddress);
const webAddress = (address: string) => (/^https?:\/\//i.test(address) ? cleanAddress(address) : "");

/** Security invariant: what a bot is told about a pick holds no sign-in or key that came along in a web address. */
export function withoutSecrets<T extends Omit<ScreenPick, "picture" | "number">>(pick: T): T {
  const { name, address, words } = SCREEN_PICK_LIMITS;
  return {
    ...pick,
    window: cleanAddressesIn(pick.window).slice(0, name),
    page: cleanAddressesIn(pick.page).slice(0, name),
    label: cleanAddressesIn(pick.label).slice(0, name),
    url: webAddress(pick.url).slice(0, address),
    link: webAddress(pick.link).slice(0, address),
    value: cleanIfAddress(pick.value.trim()).slice(0, words),
    text: cleanIfAddress(pick.text.trim()).slice(0, words),
    selection: cleanIfAddress(pick.selection.trim()).slice(0, words),
  };
}
