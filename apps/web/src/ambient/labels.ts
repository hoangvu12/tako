import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

const AMBIENT_LABELS = {
  idle: "ambient.status.idle",
  thinking: "ambient.status.thinking",
  working: "ambient.status.working",
  talking: "ambient.status.talking",
  "needs-you": "ambient.status.needsYou",
  done: "ambient.status.done",
  error: "ambient.status.error",
  now: "ambient.now",
  open: "ambient.open",
  replyTo: "ambient.replyTo",
  send: "ambient.send",
  allow: "ambient.allow",
  deny: "ambient.deny",
  newBot: "ambient.newBot",
  quiet: "ambient.quiet",
  island: "ambient.island",
  dock: "ambient.dock",
  reorder: "ambient.reorder",
  stop: "ambient.stop",
  more: "ambient.more",
  answer: "ambient.answer",
  openShort: "ambient.openShort",
  sent: "ambient.sent",
  dismiss: "ambient.dismiss",
  waiting: "ambient.status.waiting",
  wakeQuestion: "ambient.wake.question",
  wakeApproval: "ambient.wake.approval",
  wakeSignIn: "ambient.wake.signIn",
  wakeReview: "ambient.wake.review",
  wakeNeedsYou: "ambient.wake.needsYou",
  wakeFailed: "ambient.wake.failed",
  wakeLongDone: "ambient.wake.longDone",
  wakeScheduled: "ambient.wake.scheduled",
  pointHint: "ambient.point.hint",
  pointBox: "ambient.point.box",
  pointMiss: "ambient.point.miss",
  pointRefused: "ambient.point.refused",
  pointFailed: "ambient.point.failed",
  pointLost: "ambient.point.lost",
  pointArea: "ambient.point.area",
  pointAsk: "ambient.point.ask",
  pointMessage: "composer.placeholder.bot",
  pointTeach: "ambient.point.teach",
  pointMore: "ambient.point.more",
  pointTab: "ambient.point.tab",
  pointSwitch: "ambient.point.switch",
  pointAgain: "ambient.point.again",
  pointClose: "common.close",
} as const satisfies Record<string, LocaleKey>;

export type AmbientLabel = keyof typeof AMBIENT_LABELS;

export function ambientLabels(): Record<AmbientLabel, string> {
  return Object.fromEntries(Object.entries(AMBIENT_LABELS).map(([key, locale]) => [key, t(locale)])) as Record<AmbientLabel, string>;
}
