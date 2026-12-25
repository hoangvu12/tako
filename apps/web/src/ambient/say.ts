export type AmbientLabel =
  | "idle" | "thinking" | "working" | "talking" | "needs-you" | "done" | "error" | "now" | "open" | "reply" | "replyTo" | "send"
  | "allow" | "deny" | "newBot" | "quiet" | "quietHint" | "empty" | "emptyHint" | "island" | "dock" | "reorder" | "stop" | "more"
  | "answer" | "openShort" | "sent" | "dismiss" | "recent" | "waiting"
  | "wakeQuestion" | "wakeApproval" | "wakeSignIn" | "wakeReview" | "wakeNeedsYou" | "wakeFailed" | "wakeLongDone" | "wakeScheduled"
  | "pointHint" | "pointBox" | "pointMiss" | "pointRefused" | "pointFailed" | "pointLost" | "pointArea" | "pointAsk" | "pointMessage" | "pointTeach" | "pointMore"
  | "pointTab" | "pointSwitch" | "pointAgain" | "pointClose";
export type AmbientLabels = Partial<Record<AmbientLabel, string>>;

export function say(labels: AmbientLabels, key: AmbientLabel, params?: Record<string, string | number>): string {
  const template = labels[key] ?? "";
  return params ? template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : template;
}
