/** What the person decided about one bot on one of their own computers; kept on that computer. */
export const COMPUTER_MAY = ["ask", "always", "never"] as const;
export type ComputerMay = (typeof COMPUTER_MAY)[number];

/** The three answers to "{bot} wants to use {computer}". */
export type ComputerAnswer = "deny" | "always" | "chat";

/** Why no bot can use a device now. `no-app`: only the server runs there, so nobody could see or stop a bot. */
export type ComputerUnavailable = "offline" | "no-app" | "locked" | "unsupported" | "older-version";

/** `GET /api/computer-use/:deviceId`. A bot that isn't listed is asked about. */
export interface ComputerUseView {
  unavailable: ComputerUnavailable | null;
  bots: { botId: string; may: ComputerMay }[];
}

/** `PUT /api/computer-use/:deviceId/bots/:botId`, answered with the new `ComputerUseView`. */
export interface ComputerMayChange {
  may: ComputerMay;
}

/** The device a chat's bot works on, and what the person watches: the bot's own browser tab while it only used web pages
 * there, the whole screen from its first app on. `using` of `GET /api/bots/:id/computer-use?threadId=` and of a
 * `computer-use` event; null while the chat uses no device. */
export interface ComputerInUse {
  deviceId: string;
  name: string;
  watch: "tab" | "screen";
}

/** What the question's card stores beside its English words, so the app can ask in the person's language. */
export interface ComputerQuestion {
  deviceId: string;
  name: string;
}
