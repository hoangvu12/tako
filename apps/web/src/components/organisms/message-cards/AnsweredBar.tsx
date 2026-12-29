import { Fragment, useState, type ReactNode } from "react";
import { ASK_FIRST_CARDS, RUN_COMMAND_TOOL, TAKO_ACTION_CARD } from "../../../../../../packages/shared/ask-first";
import { cardKind, type ToolKind } from "../../../../../../packages/shared/kinds-of";
import { Check, FileText, Globe, Send, ShieldCheck, SquareTerminal } from "@/icons";
import { outboundApp, outboundCalls, outboundSummary } from "@/lib/approval-summary";
import { appToolWords } from "@/lib/app-tools";
import { useThisDevice } from "@/lib/devices";
import { namingBots, type LinePart } from "@/lib/event-of";
import { t, tFromServer } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { cn } from "@/lib/cn";
import { openSettings } from "@/lib/open-settings";
import { editRuleNext, saveCardRule } from "@/lib/permission-card";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import type { LocaleKey } from "@/locales";
import { useStore, type OptionCardData } from "@/state/store";
import { CardSettledRow, type AskSettledTone } from "./AskCard";
import { BotName } from "@/components/atoms/tako/BotName";
import { Button } from "@/components/atoms/Button";
import { WordsWithFaces } from "@/components/organisms/chat/EventRow";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { Icon } from "@/components/atoms/icons/Icon";
import { RevealedText } from "@/components/organisms/message-cards/RevealedText";
import { sendOutcome } from "./ReviewCards";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { UndoSlot } from "./UndoSlot";

export interface Bar {
  icon: ReactNode;
  label: string;
  what: string;
  whatParts?: readonly LinePart[];
  did?: { words: string; tone: AskSettledTone | "failed" };
  title?: string;
  detail?: ReactNode;
}

const firstLineOf = (text: string): string => text.trim().split("\n", 1)[0] ?? "";

const CHAT_FOLDER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function folderOf(path: string): string {
  const name = path.replace(/[\\/]+$/u, "").split(/[\\/]/u).at(-1) ?? "";
  return CHAT_FOLDER.test(name) ? "" : name;
}

function Exact({ text }: { text: string }) {
  return (
    <pre tabIndex={0} aria-label={t("approval.aria.details")}
      className="mt-2 max-h-40 w-full overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-transparent bg-(--card-code-fill) px-3 py-2 text-start font-mono text-label text-ink">
      <RevealedText text={text} />
    </pre>
  );
}

const inWords = (name: string): string => {
  const words = name.replace(/[_-]+/gu, " ").replace(/([a-z])([A-Z])/gu, "$1 $2").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function valueInWords(value: unknown): string {
  if (Array.isArray(value)) return value.map(valueInWords).join("; ");
  if (value && typeof value === "object") return Object.entries(value).map(([name, one]) => `${inWords(name)}: ${valueInWords(one)}`).join(", ");
  return String(value);
}

const CUT_FIELD = /"((?:[^"\\]|\\.)+)"\s*:\s*(?:"((?:[^"\\]|\\.)*)("?)|([^",{}[\]]+))/gu;

function fieldsCutShort(text: string): [string, string][] | null {
  if (!text.trimStart().startsWith("{")) return null;
  const unescaped = (quoted: string) => { try { return JSON.parse(`"${quoted.replace(/\\$/u, "")}"`) as string; } catch { return quoted; } };
  return [...text.matchAll(CUT_FIELD)].map(([, name = "", words, closed, bare]) => [inWords(unescaped(name)), words === undefined ? (bare ?? "").trim() : `${unescaped(words)}${closed ? "" : "…"}`]);
}

function fieldsOf(text: string): [string, string][] | null {
  try {
    const input: unknown = JSON.parse(text);
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    return Object.entries(input).filter(([, value]) => value !== null && value !== "")
      .map(([name, value]) => [inWords(name), valueInWords(value)]);
  } catch {
    return fieldsCutShort(text);
  }
}

function messageIn(text: string): string | undefined {
  try {
    const input = JSON.parse(text) as Record<string, unknown> | null;
    return [input?.body, input?.text, input?.message].find((words): words is string => typeof words === "string" && words.trim().length > 0);
  } catch {
    return undefined;
  }
}

function Asked({ text, alreadyNamed }: { text: string; alreadyNamed?: string }) {
  const fields = fieldsOf(text)?.filter(([, value]) => value !== alreadyNamed);
  if (!fields) return text.trim() ? <Exact text={text} /> : null;
  if (!fields.length) return null;
  return (
    <dl tabIndex={0} aria-label={t("approval.aria.details")} className="mt-2 max-h-60 overflow-y-auto overscroll-contain rounded-[12px] bg-(--card-code-fill) px-3.5 py-1.5">
      {fields.map(([name, value]) => (
        <div key={name} className="grid min-h-[34px] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-3 py-1.5 text-body sm:grid-cols-[176px_minmax(0,1fr)]">
          <dt className="break-words text-ink">{name}</dt>
          <dd dir="auto" className="min-w-0 whitespace-pre-wrap font-medium text-ink [overflow-wrap:anywhere]"><RevealedText text={value} /></dd>
        </div>
      ))}
    </dl>
  );
}

const UNASKED = {
  sent: { "full-access": "chat.bar.sentByLevel", "second-ai": "chat.bar.sentBySecondAi", unknown: "chat.bar.sentUnasked" },
  deleted: { "full-access": "chat.bar.deletedByLevel", "second-ai": "chat.bar.deletedBySecondAi", unknown: "chat.bar.deletedUnasked" },
} as const;

export const unaskedWords = (did: keyof typeof UNASKED, because: OptionCardData["notAskedBecause"]): string =>
  t(UNASKED[did][because ?? "unknown"], { level: t("permissionMode.full") });

export function Unasked({ words }: { words: string }) {
  return (
    <p className="mt-3 flex items-center gap-1.5 text-label">
      <Check size={14} aria-hidden="true" className="shrink-0 text-success" />
      <span className="min-w-0 break-words">{words}</span>
    </p>
  );
}

function EditRule({ rule, className }: { rule: string; className?: string }) {
  const { dispatch } = useStore();
  return (
    <Button size="card" onClick={() => { editRuleNext(rule); dispatch(openSettings("permissions")); }} className={className}>{t("permCard.editRule")}</Button>
  );
}

export function RuleLine({ title, rule, removed = false, undo }: { title: string; rule: string; removed?: boolean; undo?: ReactNode }) {
  return (
    <div data-under-rule="" className={cn("mt-3 flex items-end gap-3", undo && "max-sm:flex-col max-sm:items-stretch max-sm:gap-2")}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-label text-ink-tertiary">
          <ShieldCheck size={14} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 break-words">{title}</span>
        </p>
        <p dir="auto" className="break-words text-body text-ink">{rule}</p>
      </div>
      {!removed && <span className="flex shrink-0 items-center justify-end gap-1">{undo}<EditRule rule={rule} /></span>}
    </div>
  );
}

export function AppLogo({ logo }: { logo: NonNullable<ReturnType<typeof appLogo>> }) {
  const size = logo.padded ? 14 : 34;
  return <img src={logo.src} alt="" draggable={false} width={size} height={size} className="max-w-none shrink-0 object-contain" />;
}

function whatHappened(card: OptionCardData, app: string, left: "sent" | "deleted" | undefined): Bar["did"] {
  const state = card.sendResult?.state;
  if (state === "sent") return left ? { words: t(left === "sent" ? "emailReview.sent" : "chat.bar.deleted"), tone: "done" } : undefined;
  if (state === "failed") return { words: t(left === "sent" ? "emailReview.failed" : "chat.bar.didNotWork"), tone: "failed" };
  if (state === "unknown") return { words: t(left === "sent" ? "emailReview.unknown" : "chat.bar.checkApp", { app }), tone: "failed" };
  return undefined;
}

function appBar(card: OptionCardData, kind: ToolKind, allowed: boolean): Bar {
  const { app, domain, action, target, share } = card.appAction!;
  const logo = appLogo(app);
  const left = kind === "app-send" || kind === "message" ? "sent" : kind === "app-delete" ? "deleted" : undefined;
  const asked = card.script?.first ?? card.subtitle;
  const shortFacts = target ? "" : (fieldsOf(asked) ?? []).filter(([, value]) => value.length <= 40).slice(0, 3).map(([field, value]) => `${field} ${value}`).join(", ");
  const named = share && target ? "anyoneWithLink" in share ? t("permCard.shareAnyone", { thing: target }) : t("permCard.shareWith", { thing: target, who: share.withPerson })
    : target || shortFacts ? t("chat.bar.actionOn", { action, target: target ?? shortFacts }) : action;
  const did = allowed ? whatHappened(card, app, left) : undefined, done = did?.tone === "done";
  const message = left === "sent" ? messageIn(asked) : undefined;
  return {
    icon: logo ? <AppLogo logo={logo} /> : <ServiceTile size={20} card={{ label: app, domain: domain ?? null, padded: true }} />,
    label: app,
    what: done ? target ?? action : named,
    ...(did ? { did } : {}),
    title: done && target ? target : action,
    detail: (
      <>
        {done && target && <p>{action}</p>}
        {message ? <p dir="auto" className="mt-2 whitespace-pre-wrap text-ink">{message}</p> : <Asked text={asked} alreadyNamed={left === "deleted" && done ? target : undefined} />}
        {card.underRule ? <RuleLine title={t("permCard.underRule")} rule={card.underRule} />
          : done && card.autoApplied && <Unasked words={unaskedWords(left === "sent" ? "sent" : "deleted", card.notAskedBecause)} />}
      </>
    ),
  };
}

function sendBar(card: OptionCardData, allowed: boolean): Bar {
  const calls = outboundCalls(card), app = outboundApp(calls) ?? card.outboundRequest!.app;
  const logo = appLogo(app);
  const summed = outboundSummary(card)!;
  const what = summed.summary || summed.headline.replace(/\s*[?？]$/u, "");
  const sent = sendOutcome(card);
  return {
    icon: logo ? <AppLogo logo={logo} /> : <Send size={13} />,
    label: app ?? t("chat.bar.action"),
    what,
    ...(allowed ? { did: { words: sent.line, tone: sent.mark === "done" ? "done" as const : sent.mark === "waiting" ? "expired" as const : "failed" as const } } : {}),
    title: what,
    detail: <Exact text={card.subtitle} />,
  };
}

const STEP_TITLE: Partial<Record<string, LocaleKey>> = {
  Write: "approval.tool.writeFile", Edit: "approval.tool.editFile", MultiEdit: "approval.tool.editFile", NotebookEdit: "approval.tool.editFile", edit: "approval.tool.editFile",
  delete: "approval.tool.deleteFile", WebFetch: "approval.tool.fetchWebPage", fetch: "approval.tool.fetchWebPage", WebSearch: "approval.tool.searchWeb",
};

function stepBar(card: OptionCardData, kind: ToolKind, botName: string, here: string): Bar {
  const text = card.subtitle ?? "";
  if (card.computer) {
    const said = { name: botName, computer: card.computer.name }, used = card.answered === "allow" && !card.expired;
    const whyNot = card.computer.setToNever ? "chat.bar.computerSetToNever" : card.dismissed ? "chat.bar.computerNobodyAnswered" : "chat.bar.computerSaidNo";
    const line = namingBots(used ? "chat.bar.usesThisComputer" : "chat.bar.askedForThisComputer", [{ name: botName }]);
    return {
      icon: <Icon name="display" size={13} />, label: card.computer.name, what: line.words, whatParts: line.parts,
      title: t(used ? "chat.bar.usesComputer" : "approval.computer.line", said), detail: t(used ? "chat.bar.usesComputerDetail" : whyNot, { ...said, choice: t("permissionComputers.never") }),
    };
  }
  if (kind === "command" || kind === "remote-command") {
    const command = card.exactCommand?.command ?? text;
    const folder = card.exactCommand?.cwd ? folderOf(card.exactCommand.cwd) : "", computer = card.tool === RUN_COMMAND_TOOL ? card.title : here;
    const where = folder && computer ? t("chat.bar.inFolderOn", { folder, computer }) : folder ? t("chat.bar.inFolder", { folder }) : computer ? t("chat.bar.onComputer", { computer }) : "";
    return { icon: <SquareTerminal size={13} />, label: t("chat.bar.command"), what: firstLineOf(command), title: t("approval.tool.runCommand"), detail: <>{where && <p>{where}</p>}<Exact text={command} /></> };
  }
  const titled = STEP_TITLE[card.tool ?? ""];
  const named = fieldsOf(text)?.[0]?.[1] ?? firstLineOf(text);
  if (kind === "file-change") {
    const written = fieldsOf(text) ? "" : text.slice(text.indexOf("\n") + 1 || text.length);
    return { icon: <FileText size={13} />, label: t("chat.bar.file"), what: named, title: t(titled ?? "approval.tool.editFile"), detail: written ? <><p dir="auto" className="break-words">{named}</p><Exact text={written} /></> : <Asked text={text} /> };
  }
  if (kind === "browser-commit" || titled) return { icon: <Globe size={13} />, label: t("chat.bar.web"), what: named, title: t(titled ?? "approval.tool.fetchWebPage"), detail: <Asked text={text} /> };
  if (card.tool === TAKO_ACTION_CARD && card.autoApplied) return { icon: <ShieldCheck size={13} />, label: t("chat.bar.action"), what: "", did: { words: card.title, tone: "done" }, title: card.title, detail: <>{text.trim() && <Exact text={text} />}<Unasked words={unaskedWords("deleted", card.notAskedBecause)} /></> };
  const own = (ASK_FIRST_CARDS as readonly string[]).includes(card.tool ?? "");
  const tool = card.tool ? appToolWords(card.tool) ?? inWords(card.tool.replace(/^mcp__[^_]+__/u, "")) : t("approval.tool.takeAction");
  const botToDelete = card.actionKind === "delete-bot" ? /^bot: (.+)$/mu.exec(text)?.[1] : undefined;
  const what = own ? card.tool === TAKO_ACTION_CARD ? [card.title, botToDelete].filter(Boolean).join(" · ") : named || card.title : tool;
  return { icon: <ShieldCheck size={13} />, label: t(own ? "chat.bar.action" : "chat.bar.tool"), what, title: what, detail: text.trim() ? <Asked text={text} /> : undefined };
}


function proposalBar(card: OptionCardData): Bar {
  const text = card.subtitle ?? "", held = tFromServer(card.heldCode, card.held);
  const detail = text.trim() || held ? <>{text.trim() && <Exact text={text} />}{held && <p className="mt-2 text-label text-warning">{held}</p>}</> : undefined;
  const routine = card.routineRequest?.operation, deleted = card.teamSetupRequest?.deletion;
  const [icon, label, name] = routine ? [<Icon name="clock" size={13} />, t("side.tab.routine"), routine.action === "create" ? routine.routine.name : ""]
    : card.skillRequest ? [<ShieldCheck size={13} />, t("composer.command.skillTag"), card.skillRequest.name]
    : card.profileRequest ? [<ShieldCheck size={13} />, t("settings.profile.title"), card.profileRequest.targetName]
    : card.modelRequest ? [<ShieldCheck size={13} />, t("settings.title"), card.modelRequest.targetName]
    : card.mcpRequest ? [<ShieldCheck size={13} />, t("connectApps.mcpServer"), card.title]
    : [<ShieldCheck size={13} />, t("botPanel.section.bot"), deleted?.name ?? card.title];
  const what = name || firstLineOf(text) || card.title;
  const bot = card.profileRequest?.targetName ?? card.modelRequest?.targetName ?? deleted?.name;
  return { icon, label, what, ...(bot ? { whatParts: [{ bots: [{ name: bot }], words: bot }] } : {}), title: what, detail };
}

export const isProposal = (card: OptionCardData): boolean =>
  Boolean(card.routineRequest || card.skillRequest || card.profileRequest || card.modelRequest || card.teamSetupRequest || card.mcpRequest);

export function barFor(card: OptionCardData, botName: string, allowed: boolean, here = ""): Bar {
  const kind = cardKind(card);
  return isProposal(card) ? proposalBar(card) : card.appAction ? appBar(card, kind, allowed) : card.outboundRequest ? sendBar(card, allowed) : stepBar(card, kind, botName, here);
}

function RuleToSave({ rule, busy, onSave, onCancel }: { rule: string; busy: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-label text-ink-tertiary">
        <ShieldCheck size={14} aria-hidden="true" className="shrink-0" />
        {t("permCard.always.adding")}
      </p>
      <p dir="auto" className="break-words text-body text-ink">{rule}</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button look="quiet" size="card" onClick={onCancel}>{t("approval.action.cancel")}</Button>
        <Button look="primary" size="card" busy={busy} onClick={onSave}>{t("approval.action.alwaysAllow")}</Button>
      </div>
    </div>
  );
}

export function useCardRule(card: OptionCardData, threadId: string | undefined, ruleStandsBelow = false) {
  const [busy, setBusy] = useState(false);
  const [showsRule, setShowsRule] = useState(false);
  const person = useOwnerOrAdmin() !== false;
  const { ruleSaved, requestId } = card;
  const mayChange = person && Boolean(threadId && requestId);
  const change = (save: boolean) => {
    setBusy(true);
    void saveCardRule(threadId!, requestId!, save).catch(() => {}).finally(() => { setBusy(false); setShowsRule(false); });
  };
  const saved = ruleSaved && !ruleSaved.undone ? ruleSaved.rule : undefined;
  const offer = mayChange && card.expired && !ruleSaved ? card.ruleOffer : undefined;
  const nextTime = (className?: string) => offer && !showsRule
    ? <Button size="card" onClick={() => setShowsRule(true)} className={className}>{t("permCard.alwaysNextTime")}</Button> : undefined;
  const undo = mayChange && ruleSaved && !ruleSaved.wasThere
    ? <UndoSlot undone={ruleSaved.undone === true} undoing={busy} onUndo={() => change(false)} takesBack="rule" className="text-label" /> : undefined;
  if (ruleStandsBelow) return { below: ruleSaved && <RuleLine title={t(saved ? "permCard.ruleSaved" : "permCard.ruleRemoved")} rule={ruleSaved.rule} removed={!saved} undo={undo} /> };
  const onPhone = saved ? <EditRule rule={saved} /> : nextTime();
  return {
    saved,
    onPhone: onPhone && <div className="mt-3 flex justify-end sm:hidden">{onPhone}</div>,
    action: undo || saved ? <span className="flex items-center gap-1">{undo}{saved && <EditRule rule={saved} className="max-sm:hidden" />}</span> : nextTime("max-sm:hidden"),
    below: offer && showsRule ? <RuleToSave rule={offer} busy={busy} onSave={() => change(true)} onCancel={() => setShowsRule(false)} /> : undefined,
  };
}

export function RuleOnOpenCard({ card, threadId, className }: { card: OptionCardData; threadId: string; className?: string }) {
  const { below } = useCardRule(card, threadId, true);
  return below ? <div className={className}>{below}</div> : null;
}

export function AnsweredBar({ card, botName, allowedWords, threadId }: { card: OptionCardData; botName: string; allowedWords?: string; threadId?: string }) {
  const expired = card.expired === true;
  const allowed = card.answered === "allow" && !expired;
  const proposal = isProposal(card);
  const elsewhere = useOtherDevice(), here = useThisDevice();
  const bar = barFor(card, botName, allowed, elsewhere?.name ?? here?.name ?? "");
  const { saved, onPhone, action, below } = useCardRule(card, threadId, bar.did?.tone === "failed");
  const answered = bar.did?.words ?? (expired ? t(card.computer ? "chat.bar.expired" : "chat.bar.expiredNotDone")
    : !allowed ? t(proposal ? "approval.status.cancelled" : "approval.status.denied")
    : card.computer ? t(card.computer.answer === "always" ? "chat.bar.alwaysAllowed" : "chat.bar.allowedChat")
    : card.allowedFor ? t("chat.bar.allowedSession")
    : allowedWords ?? (card.script || proposal ? t("approval.status.allowed") : t("chat.bar.allowedOnce")));
  const tone = bar.did?.tone ?? (allowed || saved ? "done" : expired ? "expired" : "closed");
  const via = card.answeredBy?.via;
  const how = via ? t(via === "call" ? "approval.status.byVoice" : "approval.status.byReaction") : "";
  const summary = saved ? [saved] : [answered, bar.whatParts ? <WordsWithFaces parts={bar.whatParts} /> : bar.what, how];
  return (
    <CardSettledRow key={tone} icon={bar.icon} label={saved ? t("permCard.ruleSaved") : bar.label} tone={tone} ariaLabel={`${bar.label}: ${saved ? t("permCard.ruleSaved") : answered}`}
      summary={summary.filter(Boolean).map((one, index) => <Fragment key={index}>{index > 0 && " · "}{one}</Fragment>)} summaryWraps={Boolean(saved || bar.whatParts)} title={bar.title}
      detail={saved ? <>{bar.detail}{onPhone}</> : expired && !card.computer ? <><p>{t("permCard.didnt", { name: botName })}</p>{bar.detail}{onPhone}</> : bar.detail}
      action={action} below={below} />
  );
}

export function DeletedBotBar({ name }: { name: string }) {
  return (
    <CardSettledRow label={<BotName bot={{ name, color: "blue" }} />} summary={t("chat.bar.deleted")} summaryWraps ariaLabel={t("chat.line.botDeleted", { name })} />
  );
}
