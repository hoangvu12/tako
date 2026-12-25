/** What a computer is reached through: an SSH box holding one Desktop per bot, or E2B giving each bot its own sandbox. */
export type ComputerKind = "ssh" | "e2b";

/** One computer the owner added once in Settings, kept on Home. Its key or token stays in the vault and is never sent back. */
export interface WireComputer {
  id: string;
  kind: ComputerKind;
  name: string;
  /** `user@host:port` as the owner typed it, without the parts left out; `E2B` for an E2B computer. */
  address: string;
  /** The bot setting `vpsAlias` that puts a bot's Desktop on this computer. */
  alias: string;
}

/** `GET /api/computers`. */
export interface ComputersView {
  computers: WireComputer[];
}

/** How Tako signs in to an SSH box: a private key, a token used as the user name with no key, or a password, with which it
 * installs a key of its own on the box once. */
export type SshLogin = "key" | "token" | "password";

/** `POST /api/computers`. `secret` is the SSH private key, token or password for `login`, or the E2B API key when `kind` is
 * `e2b` (then `address` is unused). */
export interface NewComputer {
  kind?: ComputerKind;
  login?: SshLogin;
  name: string;
  address: string;
  secret: string;
}

const DEVICE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CONNECTED_COMPUTER_ID = /^[0-9a-f]{12}$/;

export function onlyComputer(setting: string | undefined): { id: string; place: "local" | "cloud" } | null {
  if (setting === undefined) return null;
  if (DEVICE_ID.test(setting)) return { id: setting, place: "local" };
  return CONNECTED_COMPUTER_ID.test(setting) ? { id: setting, place: "cloud" } : null;
}

export const allowsMoreComputers = (from: string | null | undefined, to: string | null | undefined): boolean => (from ?? null) !== null && to !== "off" && to !== from;

export const hasOwnBrowser = (bot: { browser?: boolean; computer?: string }): boolean => bot.browser !== false && bot.computer !== "off";

export const COMPUTER_ALIAS_PREFIX = "tako-computer-";
export const E2B_COMPUTER_ALIAS_PREFIX = "tako-e2b-";
