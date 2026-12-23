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

const ADDRESS_START = /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:[\w-]+(?:\.[\w-]+)+(?::\d+)?|(?:[\w-]+|\[[\da-f:]+\]):\d+)[/?#;])/i;
const ACCOUNT = /^((?:[a-z][a-z0-9+.-]*:)?\/\/)[^/?#\\]*@/i;
const PARAMETER = /(^|[?&;])([^=&;#?/]+)=((?:(?!\?[^=&;#?/]+=)[^&;#])*)/g;
const SECRET_NAMES = new Set([
  "code", "accesscode", "authcode", "authorizationcode", "auth", "oauth", "authorization", "credential", "credentials", "sig", "signature",
  "key", "apikey", "accesskey", "authkey", "privatekey", "secretkey", "sessionkey", "signingkey", "subscriptionkey", "secret", "apisecret", "clientsecret",
  "password", "passwd", "pwd", "userpassword", "newpassword", "oldpassword", "session", "sessionid", "sessid", "jsessionid", "phpsessid",
  "token", "accesstoken", "apitoken", "authtoken", "bearertoken", "csrftoken", "idtoken", "invitetoken", "oauthtoken", "refreshtoken", "resettoken", "sessiontoken", "verificationtoken", "xsrftoken",
  "awsaccesskeyid", "xamzcredential", "xamzsecuritytoken", "xamzsignature", "xgoogcredential", "xgoogsignature",
]);
const ADDRESSES_INSIDE = 2;

function decoded(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

const isSecret = (name: string) => SECRET_NAMES.has(decoded(name).replace(/[^a-z0-9]/gi, "").toLowerCase());
const isAddress = (text: string) => ADDRESS_START.test(text) || text.startsWith("/");

function withoutSecretValues(text: string, inside: number): string {
  return text.replace(PARAMETER, (whole, before: string, name: string, value: string) => {
    if (isSecret(name)) return `${before}${name}=`;
    if (!inside) return whole;
    const inner = decoded(value), kept = isAddress(inner) ? withoutSecretParts(inner, inside - 1) : withoutSecretValues(inner, inside - 1);
    return kept === inner ? whole : `${before}${name}=${inner === value ? kept : encodeURIComponent(kept)}`;
  });
}

function withoutSecretParts(address: string, inside: number): string {
  return withoutSecretValues(address.replace(/#.*=.*$/s, "").replace(ACCOUNT, "$1"), inside);
}

const cleanAddress = (address: string) => redactSecretsInText(withoutSecretParts(address, ADDRESSES_INSIDE));
const cleanIfAddress = (text: string) => (ADDRESS_START.test(text) && !/\s/.test(text) ? cleanAddress(text) : text);
const cleanAddressesIn = (title: string) => title.replace(/\S+/g, cleanIfAddress);
const webAddress = (address: string) => (/^https?:\/\//i.test(address) ? cleanAddress(address) : "");

export function withoutSecretsInAddresses<T extends Omit<ScreenPick, "picture" | "number">>(pick: T): T {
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
