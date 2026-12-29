/** What the person decided about bots on one of their own computers, the same for every bot; kept on that computer. */
export const COMPUTER_MAY = ["ask", "always", "never"] as const;
export type ComputerMay = (typeof COMPUTER_MAY)[number];

/** The three answers to "{bot} wants to use {computer}". */
export type ComputerAnswer = "deny" | "always" | "chat";

/** Why no bot can use a device now. `no-app`: only the server runs there, so nobody could see or stop a bot. */
export type ComputerUnavailable = "offline" | "no-app" | "locked" | "unsupported" | "older-version";

/** Why a bot had to stop on a device before it was done. `pressed`: the person's own Stop or Esc. `used`: they used the mouse or
 * keyboard while the bot had them. `failed`: the app could no longer show or stop the bot. */
export const COMPUTER_STOPS = ["pressed", "used", "locked", "asleep", "app-closed", "failed"] as const;
export type ComputerStop = (typeof COMPUTER_STOPS)[number];

/** `GET /api/computer-use/:deviceId`. `no-app`, `locked` and `unsupported` only rule out the screen: commands and
 * files still work there. `may` is null while the computer can't be asked. */
export interface ComputerUseView {
  unavailable: ComputerUnavailable | null;
  may: ComputerMay | null;
}

/** `PUT /api/computer-use/:deviceId`, answered with the new `ComputerUseView`. */
export interface ComputerMayChange {
  may: ComputerMay;
}

/** The computer a chat's bot works on, and what the person watches: the bot's own browser tab while it only used web pages
 * there, the whole screen from its first app on. `deviceId` is null for a rented computer, which is no device of the person. `using` of `GET /api/bots/:id/computer-use?threadId=` and of a
 * `computer-use` event; null while the chat uses no computer. */
export interface ComputerInUse {
  deviceId: string | null;
  name: string;
  watch: "tab" | "screen";
}

/** What the question's card stores beside its English words, so the app can ask in the person's language. */
export interface ComputerQuestion {
  deviceId: string;
  name: string;
}
