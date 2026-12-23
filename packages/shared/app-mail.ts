import type { EmailReview } from "./email-review.ts";
import type { ConnectorCall } from "./outbound.ts";

export interface AppMail {
  how: "new" | "reply" | "forward" | "draft";
  /** Null when the call doesn't say everything that would go out. */
  review: EmailReview | null;
  /** The send is the action's last request, so an error answer from the app means nothing went out. */
  certain?: true;
}

const MAILBOXES: ReadonlySet<string> = new Set(["gmail", "outlook"]);
const SENDS_NOTHING = /draft_reply|create_draft|update_draft|delete_draft|label|archive|trash|folder|mark|move/;
const HOW: ReadonlyArray<[RegExp, AppMail["how"]]> = [[/send_?draft/i, "draft"], [/reply/i, "reply"], [/forward/i, "forward"]];

export function appMailOf(call: ConnectorCall): AppMail | null {
  const { app } = call;
  if (!app || !MAILBOXES.has(app.id) || app.effect === "read") return null;
  const input = call.arguments && typeof call.arguments === "object" ? call.arguments as Record<string, unknown> : {};
  if (app.raw) return input.method === "GET" ? null : { how: "new", review: null };
  if (SENDS_NOTHING.test(app.action)) return null;
  return { how: HOW.find(([name]) => name.test(app.action))?.[1] ?? "new", review: null };
}
