import { redactSecretsInText } from "../../redact.ts";
import type { Message } from "../../store.ts";
import { withoutAttachments } from "../typed-in-chat.ts";
import { noArguments, readArguments } from "./arguments.ts";
import { CHAT, type LookUp, type Report } from "./contract.ts";
import { pathOf } from "./steps.ts";
import { clipEnd } from "./text.ts";

const MESSAGES = 8;
const MESSAGE_CHARS = 1_000;

const isBetweenTheTwo = ({ role, kind, via, peerAsk, relayed, aside, forModel }: Message): boolean =>
  kind === "text" && (role === "user" || role === "bot") && via !== "call" && !peerAsk && !relayed && !aside && !forModel;

export const readChat: LookUp<Report> = {
  ...CHAT,
  async answer(args, call, readers) {
    const read = readArguments(noArguments, args);
    if ("refused" in read) return read;
    const written = pathOf(call, readers).filter(isBetweenTheTwo).flatMap(({ role, text }) => {
      const words = withoutAttachments(text ?? "");
      return words ? [{ role, words }] : [];
    }).slice(-MESSAGES).map(({ role, words }) => `${role === "user" ? "User" : "You"}: ${clipEnd(redactSecretsInText(words), MESSAGE_CHARS)}`);
    return { report: written.length ? ["The last written messages of the chat, oldest first:", ...written].join("\n") : "Nothing is written in the chat." };
  },
};
