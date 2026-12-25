import type { Message } from "../store.ts";
import { typedInThisChat, writtenByPersonOf } from "../memory-trust.ts";
import { VAULT_REF_ADDRESS } from "../../../packages/shared/vault-ref.ts";
import { SECRET_VALUE_MAX_BYTES } from "../secret-vault.ts";

const RECENT_PERSON_MESSAGES = 200;
const MIN_VALUE_LENGTH = 3;
const LONG_VALUE = 12;
const FILLER = new Set(["access", "api", "token", "tokens", "key", "keys", "secret", "secrets", "auth", "bearer", "credential",
  "credentials", "the", "my", "your", "a", "an", "for", "personal", "private", "mcp", "server", "service"]);

const wordsOf = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function sameSecretName(a: string, b: string): boolean {
  const left = wordsOf(a), right = wordsOf(b);
  if (!left.length || !right.length) return false;
  if (left.join(" ") === right.join(" ")) return true;
  const core = (words: string[]) => [...new Set(words.filter((word) => !FILLER.has(word)))].sort().join(" ");
  const leftCore = core(left);
  return leftCore !== "" && leftCore === core(right);
}

function looksLikeValue(value: string): boolean {
  if (value.length < MIN_VALUE_LENGTH || Buffer.byteLength(value) > SECRET_VALUE_MAX_BYTES) return false;
  if (/^<.*>$/.test(value) || /^(?:x+|\.+|\*+|your[_-].*|changeme)$/i.test(value)) return false;
  if (value.includes(VAULT_REF_ADDRESS)) return false;
  return /\d/.test(value) || value.length >= LONG_VALUE;
}

const ENV_PAIR = /(?:^|[^\w$])(?:export\s+)?([A-Za-z][A-Za-z0-9_]*)\s*=\s*["'`]?([^\s"'`]+)/g;
const LABEL_PAIR = /^[\s>*\-•]*(?:export\s+)?(\p{L}[\p{L}\p{N}_ .-]{0,60}?)\s*[:=]\s*["'`]?([^\s"'`]+)/u;
const PROSE_PAIR = /(\p{L}[\p{L}\p{N}_ .'’-]{0,80}?):\s+["'`]?([^\s"'`]+)/u;

type Named = { name: string; value: string; prose?: true };

export function namedValues(text: string): Named[] {
  const out: Named[] = [];
  for (const line of text.split(/\r?\n/)) {
    const labelled = LABEL_PAIR.exec(line);
    if (labelled) out.push({ name: labelled[1]!.trim(), value: labelled[2]! });
    else {
      const prose = PROSE_PAIR.exec(line);
      if (prose) out.push({ name: prose[1]!.trim(), value: prose[2]!, prose: true });
    }
    for (const pair of line.matchAll(ENV_PAIR)) {
      if (!labelled || pair[1] !== labelled[1]!.trim()) out.push({ name: pair[1]!, value: pair[2]! });
    }
  }
  return out.map((pair) => ({ ...pair, value: pair.value.replace(/[,;.]+$/, "") })).filter(({ value }) => looksLikeValue(value));
}

function names(pair: Named, name: string): boolean {
  if (sameSecretName(pair.name, name)) return true;
  if (!pair.prose) return false;
  const held = new Set(wordsOf(pair.name));
  const wanted = wordsOf(name).filter((word) => !FILLER.has(word));
  return wanted.length > 0 && wanted.every((word) => held.has(word));
}

/** The value written under a name that means `name` in one text, if any. */
export function valueUnderName(text: string, name: string): string | null {
  return namedValues(text).find((pair) => names(pair, name))?.value ?? null;
}

export function pastedSecret(path: readonly Message[], wanted: readonly string[]): string | null {
  const links = wanted.filter(namesLink);
  const written = writtenByPersonOf(path);
  let seen = 0;
  for (let index = path.length - 1; index >= 0 && seen < RECENT_PERSON_MESSAGES; index--) {
    const message = path[index]!, text = message.text!;
    if (!written(message)) continue;
    seen++;
    const pairs = namedValues(text).reverse();
    for (const pair of pairs) if (wanted.some((name) => names(pair, name))) return pair.value;
    if (links.length) {
      const address = soleAddress(text);
      if (address && (namesApp(text, links) || answersBot(path, index, wanted))) return address;
      continue;
    }
    const only = soleKey(text);
    if (only && (mentions(text, only, wanted) || answersBot(path, index, wanted))) return only;
  }
  return null;
}

const USERNAME_LABEL = /^(?:user(?:\s*name)?|login|e-?mail|account|id)$/iu;
const PASSWORD_LABEL = /^(?:pass(?:word)?|pw|pwd)$/iu;
const LOGIN_LINE = /^[\s>*\-•]*([\p{L} -]{1,20}?)\s*[:=]\s*(.+?)\s*$/u;
const BARE_TOKEN = /^\s*(\S{3,})\s*$/u;
const SEPARATED_PAIR = /^\s*(\S{3,})\s+[/|]\s+(\S{3,})\s*$/u;
const QUOTED = /^(["'`])(.+)\1$/u;
const MIN_PASSWORD = 3;
const PERSON_RUN_MAX = 10;

export type PastedLogin = { username: string; password: string };

const unquoted = (value: string): string => QUOTED.exec(value)?.[2] ?? value;

const lettersOf = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const namesSite = (word: string, host: string): boolean => host.split(".").slice(0, -1).some((label) => lettersOf(label).startsWith(lettersOf(word)));

export function loginIn(text: string, host: string): PastedLogin | null {
  const lines = text.split(/\r?\n/u).filter((line) => line.trim());
  let username: string | undefined, password: string | undefined;
  for (const line of lines) {
    const pair = LOGIN_LINE.exec(line);
    if (!pair) continue;
    if (USERNAME_LABEL.test(pair[1]!.trim())) username ??= unquoted(pair[2]!);
    else if (PASSWORD_LABEL.test(pair[1]!.trim())) password ??= unquoted(pair[2]!);
  }
  if (username && password) return { username, password };
  const [first, second] = lines;
  const user = first === undefined ? undefined : BARE_TOKEN.exec(first)?.[1];
  if (lines.length === 2 && user && !namesSite(user, host) && second!.trim().length >= MIN_PASSWORD) return { username: user, password: second!.trim() };
  const bare = lines.map((line) => BARE_TOKEN.exec(line)?.[1]).filter((word): word is string => word !== undefined);
  if (bare.length === 2) return { username: bare[0]!, password: bare[1]! };
  const separated = lines.length === 1 ? SEPARATED_PAIR.exec(lines[0]!) : null;
  return separated ? { username: separated[1]!, password: separated[2]! } : null;
}

const ownersOwn = (message: Message): boolean => typedInThisChat(message) && !message.sender;

export function pastedLogin(path: readonly Message[], askId: string | undefined, host: string): (PastedLogin & { inAsk: boolean }) | null {
  const at = path.findIndex((message) => message.id === askId);
  for (let index = at; index >= 0 && at - index < PERSON_RUN_MAX; index--) {
    const message = path[index]!;
    if (!ownersOwn(message)) return null;
    const login = loginIn(message.text!, host);
    if (login) return { ...login, inAsk: index === at };
  }
  return null;
}

const LINK_WORDS = new Set(["link", "links", "url", "urls", "address", "addresses", "endpoint", "uri"]);

export function namesLink(name: string): boolean {
  return wordsOf(name).some((word) => LINK_WORDS.has(word));
}

function soleAddress(text: string): string | null {
  const found = [...new Set((text.match(/\bhttps?:\/\/[^\s"'`<>]+/giu) ?? []).map((url) => url.replace(/[)\],;.!?]+$/u, "")))];
  if (found.length !== 1 || !URL.canParse(found[0]!)) return null;
  return looksLikeValue(found[0]!) ? found[0]! : null;
}

function namesApp(text: string, links: readonly string[]): boolean {
  const held = new Set(wordsOf(text));
  return links.some((name) => wordsOf(name).filter((word) => !FILLER.has(word) && !LINK_WORDS.has(word)).every((word) => held.has(word)));
}

const BARE_KEY_MIN = 16;

function keyWord(word: string): string | null {
  const value = word.replace(/^["'`(<[]+|["'`)>\],;.!?]+$/g, "");
  if (value.length < BARE_KEY_MIN || !/\d/.test(value) || !/\p{L}/u.test(value)) return null;
  if (value.includes("://") || value.includes("@") || /^[/~]/.test(value) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/.test(value)) return null;
  return looksLikeValue(value) ? value : null;
}

function soleKey(text: string): string | null {
  const keys = [...new Set(text.split(/\s+/).map(keyWord).filter((key): key is string => key !== null))];
  return keys.length === 1 ? keys[0]! : null;
}

function mentions(text: string, key: string, wanted: readonly string[]): boolean {
  const held = new Set(wordsOf(text.split(key).join(" ")));
  return wanted.some((name) => {
    const core = wordsOf(name).filter((word) => !FILLER.has(word));
    return core.length > 0 && core.every((word) => held.has(word));
  });
}

const MCP_SERVER_TOOL = /(?:^|_)mcp_server$/;

const PLAIN = new Set(["the", "my", "your", "a", "an", "for", "mcp", "server", "service"]);

function asksFor(text: string, wanted: readonly string[]): boolean {
  if (!text.includes("?")) return false;
  const held = new Set(wordsOf(text));
  return wanted.some((name) => wordsOf(name).some((word) => !PLAIN.has(word) && held.has(word)));
}

function answersBot(path: readonly Message[], index: number, wanted: readonly string[]): boolean {
  for (let before = index - 1; before >= 0; before--) {
    const message = path[before]!;
    if (message.role === "user") return false;
    if (message.kind === "text" && message.text && asksFor(message.text, wanted)) return true;
    if (message.kind === "activity" && message.tool && MCP_SERVER_TOOL.test(message.tool.name)) return true;
    const asked = message.kind === "secret" ? message.secret : undefined;
    if (asked && !asked.dismissed && !asked.stopped && asked.savedAt === undefined && !asked.provided &&
      wanted.some((name) => sameSecretName(asked.label, name))) return true;
  }
  return false;
}
