import { LIVE_COPY, spokenApprovalPrompt, spokenConnectorPrompt, spokenQuestionPrompt, spokenReviewPrompt, spokenSecretPrompt, spokenSignInPrompt } from "../../../packages/shared/live-approval.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import { serverLine } from "../server-lines.ts";

/** One thing for the voice to say: `full` tells a voice that phrases it itself what to say, `gist` is read out as it is. */
export interface Spoken {
  full: string;
  gist: string;
}

const flat = (text: string | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();
const clipped = (text: string | undefined, limit = 300): string => {
  const whole = flat(text);
  return whole.length <= limit ? whole : `${whole.slice(0, limit).replace(/\s+\S*$/, "")}…`;
};

/** The call's own lines, in the language it is spoken in. */
export function spokenIn(language: string | undefined) {
  const line = (key: Parameters<typeof serverLine>[1], params?: Record<string, string>) => serverLine(language, key, params);
  return {
    notHeard: (): Spoken => ({ full: LIVE_COPY.notHeard, gist: line("server.call.notHeard") }),
    notClear: (): Spoken => ({ full: LIVE_COPY.notClear, gist: line("server.call.notClear") }),
    goodbye: (): Spoken => ({ full: LIVE_COPY.goodbye, gist: line("server.call.goodbye") }),
    granted: (): Spoken => ({ full: LIVE_COPY.granted, gist: line("server.call.granted") }),
    denied: (): Spoken => ({ full: LIVE_COPY.denied, gist: line("server.call.denied") }),
    noAnswer: (): Spoken => ({ full: LIVE_COPY.noAnswer, gist: line("server.call.noAnswer") }),
    saveFailed: (detail: string): Spoken => ({ full: LIVE_COPY.saveFailed(detail), gist: line("server.call.saveFailed") }),
    sendFailed: (detail: string): Spoken => ({ full: `The request could not be sent${detail ? `: ${detail}` : "."}`, gist: line("server.call.sendFailed") }),
    approval: (card: OptionCardData): Spoken => ({
      full: LIVE_COPY.permissionRequest(spokenApprovalPrompt(card)),
      gist: line("server.call.approval", { request: clipped(card.subtitle || card.title) }),
    }),
    question: (card: OptionCardData): Spoken => ({
      full: spokenQuestionPrompt(card),
      gist: [clipped(card.subtitle || card.title), ...(card.options.length ? [`${clipped(card.options.join(", "))}?`] : [])].join(" "),
    }),
    review: (card: OptionCardData): Spoken => ({ full: spokenReviewPrompt(card), gist: line("server.call.review", { title: clipped(card.title) }) }),
    connector: (name: string): Spoken => ({ full: spokenConnectorPrompt(name), gist: line("server.call.connector", { name: clipped(name, 80) }) }),
    secret: (name: string): Spoken => ({ full: spokenSecretPrompt(name), gist: line("server.call.secret", { name: clipped(name, 80) }) }),
    signIn: (name: string): Spoken => ({ full: spokenSignInPrompt(name), gist: line("server.call.signIn", { name: clipped(name, 80) }) }),
  };
}
