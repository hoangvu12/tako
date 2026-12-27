import type { ReactNode } from "react";
import { ASK_FIRST_CARDS, RUN_COMMAND_TOOL, TAKO_ACTION_CARD } from "../../../../packages/shared/ask-first";
import { cardKind, type ToolKind } from "../../../../packages/shared/kinds-of";
import { Check, FileText, Globe, Send, ShieldCheck, SquareTerminal } from "../icons";
import { outboundApp, outboundCalls, outboundSummary } from "@/lib/approval-summary";
import { appToolWords } from "@/lib/app-tools";
import { useThisDevice } from "@/lib/devices";
import { t, tFromServer } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import type { LocaleKey } from "@/locales";
import type { OptionCardData } from "@/state/store";
import { CardSettledRow, type AskSettledTone } from "./AskCard";
import { BotAvatar } from "./Avatar";
import { appLogo } from "./connect-apps/logos";
import { Icon } from "./Icon";
import { RevealedText } from "./RevealedText";
import { sendOutcome } from "./ReviewCards";
import { ServiceTile } from "./ServiceIcon";

interface Bar {
  icon: ReactNode;
  label: string;
  what: string;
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
      className="mt-2 max-h-40 w-full overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-transparent bg-(--card-code-fill) px-3 py-2 text-start font-mono text-[13px] leading-[18px] text-ink">
      <RevealedText text={text} />
    </pre>
  );
}

const inWords = (name: string): string => {
  const words = name.replace(/[_-]+/gu, " ").replace(/([a-z])([A-Z])/gu, "$1 $2").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function fieldsOf(text: string): [string, string][] | null {
  try {
    const input: unknown = JSON.parse(text);
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    return Object.entries(input).filter(([, value]) => value !== null && value !== "")
      .map(([name, value]) => [inWords(name), typeof value === "string" ? value : JSON.stringify(value)]);
  } catch {
    return null;
  }
}

function Asked({ text }: { text: string }) {
  const fields = fieldsOf(text);
  if (!fields) return text.trim() ? <Exact text={text} /> : null;
  if (!fields.length) return null;
  return (
    <dl tabIndex={0} aria-label={t("approval.aria.details")} className="mt-2 max-h-60 overflow-y-auto overscroll-contain rounded-[12px] bg-(--card-code-fill) px-3.5 py-1.5">
      {fields.map(([name, value]) => (
        <div key={name} className="grid min-h-[34px] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-3 py-1.5 text-[14px] leading-5 sm:grid-cols-[176px_minmax(0,1fr)]">
          <dt className="break-words text-ink">{name}</dt>
          <dd dir="auto" className="min-w-0 whitespace-pre-wrap font-medium text-ink [overflow-wrap:anywhere]"><RevealedText text={value} /></dd>
        </div>
      ))}
    </dl>
  );
}

export function Unasked({ words }: { words: string }) {
  return (
    <p className="mt-3 flex items-center gap-1.5 text-[13px] leading-[18px]">
      <Check size={14} aria-hidden="true" className="shrink-0 text-success" />
      <span className="min-w-0 break-words">{words}</span>
    </p>
  );
}

function AppLogo({ logo }: { logo: NonNullable<ReturnType<typeof appLogo>> }) {
  return <img src={logo.src} alt="" draggable={false} width={logo.padded ? 14 : 22} height={logo.padded ? 14 : 22} className="max-w-none shrink-0 object-contain" />;
}

function whatHappened(card: OptionCardData, app: string, left: "sent" | "deleted" | undefined): Bar["did"] {
  const state = card.sendResult?.state;
  if (state === "sent") return left ? { words: t(left === "sent" ? "emailReview.sent" : "chat.bar.deleted"), tone: "done" } : undefined;
  if (state === "failed") return { words: t(left === "sent" ? "emailReview.failed" : "chat.bar.didNotWork"), tone: "failed" };
  if (state === "unknown") return { words: t(left === "sent" ? "emailReview.unknown" : "chat.bar.checkApp", { app }), tone: "failed" };
  return undefined;
}

function appBar(card: OptionCardData, kind: ToolKind, allowed: boolean): Bar {
  const { app, domain, action, target } = card.appAction!;
  const logo = appLogo(app);
  const left = kind === "app-send" || kind === "message" ? "sent" : kind === "app-delete" ? "deleted" : undefined;
  const named = target ? t("chat.bar.actionOn", { action, target }) : action;
  const did = allowed ? whatHappened(card, app, left) : undefined, done = did?.tone === "done";
  return {
    icon: logo ? <AppLogo logo={logo} /> : <ServiceTile size={20} card={{ label: app, domain: domain ?? null, padded: true }} />,
    label: app,
    what: done ? target ?? action : named,
    ...(did ? { did } : {}),
    title: done && target ? target : action,
    detail: (
      <>
        {done && target && <p>{action}</p>}
        <Asked text={card.script?.first ?? card.subtitle} />
        {done && card.autoApplied && <Unasked words={t(left === "sent" ? "chat.bar.sentUnasked" : "chat.bar.deletedUnasked")} />}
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
    icon: logo ? <AppLogo logo={logo} /> : <Send size={12} />,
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
    return {
      icon: <Icon name="display" size={12} />, label: card.computer.name, what: t("chat.bar.usesThisComputer", { name: botName }),
      title: t(used ? "chat.bar.usesComputer" : "approval.computer.line", said), detail: t(used ? "chat.bar.usesComputerDetail" : "chat.bar.computerNotUsed", said),
    };
  }
  if (kind === "command" || kind === "remote-command") {
    const command = card.commandAllowlist?.command ?? text;
    const folder = card.commandAllowlist?.cwd ? folderOf(card.commandAllowlist.cwd) : "", computer = card.tool === RUN_COMMAND_TOOL ? card.title : here;
    const where = folder && computer ? t("chat.bar.inFolderOn", { folder, computer }) : folder ? t("chat.bar.inFolder", { folder }) : computer ? t("chat.bar.onComputer", { computer }) : "";
    return { icon: <SquareTerminal size={12} />, label: t("chat.bar.command"), what: firstLineOf(command), title: t("approval.tool.runCommand"), detail: <>{where && <p>{where}</p>}<Exact text={command} /></> };
  }
  const titled = STEP_TITLE[card.tool ?? ""];
  if (kind === "file-change") return { icon: <FileText size={12} />, label: t("chat.bar.file"), what: firstLineOf(text), title: t(titled ?? "approval.tool.editFile"), detail: <Exact text={text} /> };
  if (kind === "browser-commit" || titled) return { icon: <Globe size={12} />, label: t("chat.bar.web"), what: firstLineOf(text), title: t(titled ?? "approval.tool.fetchWebPage"), detail: <Exact text={text} /> };
  const own = (ASK_FIRST_CARDS as readonly string[]).includes(card.tool ?? "");
  const tool = card.tool ? appToolWords(card.tool) ?? inWords(card.tool.replace(/^mcp__[^_]+__/u, "")) : t("approval.tool.takeAction");
  const what = own ? card.tool === TAKO_ACTION_CARD ? card.title : firstLineOf(text) || card.title : tool;
  return { icon: <ShieldCheck size={12} />, label: t(own ? "chat.bar.action" : "chat.bar.tool"), what, title: what, detail: text.trim() ? <Exact text={text} /> : undefined };
}

const ALLOWED_FOR = { always: "chat.bar.alwaysAllowed", session: "chat.bar.allowedSession", task: "chat.bar.allowedTask" } as const;

function proposalBar(card: OptionCardData): Bar {
  const text = card.subtitle ?? "", held = tFromServer(card.heldCode, card.held);
  const detail = text.trim() || held ? <>{text.trim() && <Exact text={text} />}{held && <p className="mt-2 text-[13px] leading-[18px] text-warning">{held}</p>}</> : undefined;
  const routine = card.routineRequest?.operation, deleted = card.teamSetupRequest?.deletion;
  const [icon, label, name] = routine ? [<Icon name="clock" size={12} />, t("side.tab.routine"), routine.action === "create" ? routine.routine.name : ""]
    : card.skillRequest ? [<ShieldCheck size={12} />, t("composer.command.skillTag"), card.skillRequest.name]
    : card.profileRequest ? [<ShieldCheck size={12} />, t("settings.profile.title"), card.profileRequest.targetName]
    : card.modelRequest ? [<ShieldCheck size={12} />, t("settings.title"), card.modelRequest.targetName]
    : card.mcpRequest ? [<ShieldCheck size={12} />, t("connectApps.mcpServer"), card.title]
    : [<ShieldCheck size={12} />, t("botPanel.section.bot"), deleted?.name ?? card.title];
  const what = name || firstLineOf(text) || card.title;
  return { icon, label, what, title: what, detail };
}

const isProposal = (card: OptionCardData): boolean =>
  Boolean(card.routineRequest || card.skillRequest || card.profileRequest || card.modelRequest || card.teamSetupRequest || card.mcpRequest);

export function AnsweredBar({ card, botName, allowedWords }: { card: OptionCardData; botName: string; allowedWords?: string }) {
  const expired = card.expired === true;
  const allowed = card.answered === "allow" && !expired;
  const kind = cardKind(card), proposal = isProposal(card);
  const elsewhere = useOtherDevice(), here = useThisDevice();
  const bar = proposal ? proposalBar(card) : card.appAction ? appBar(card, kind, allowed) : card.outboundRequest ? sendBar(card, allowed) : stepBar(card, kind, botName, elsewhere?.name ?? here?.name ?? "");
  const answered = bar.did?.words ?? (expired ? t("chat.bar.expired")
    : !allowed ? t(proposal ? "approval.status.cancelled" : "approval.status.denied")
    : card.computer ? t(card.computer.answer === "always" ? "chat.bar.alwaysAllowed" : "chat.bar.allowedChat")
    : card.allowedFor ? t(ALLOWED_FOR[card.allowedFor])
    : allowedWords ?? (card.script || proposal ? t("approval.status.allowed") : t("chat.bar.allowedOnce")));
  const tone = bar.did?.tone ?? (allowed ? "done" : expired ? "expired" : "closed");
  const via = card.answeredBy?.via;
  const how = via ? t(via === "call" ? "approval.status.byVoice" : "approval.status.byReaction") : "";
  return (
    <CardSettledRow key={tone} icon={bar.icon} label={bar.label} tone={tone} ariaLabel={`${bar.label}: ${answered}`}
      summary={[answered, bar.what, how].filter(Boolean).join(" · ")} title={bar.title} detail={bar.detail} />
  );
}

export function DeletedBotBar({ name }: { name: string }) {
  return (
    <CardSettledRow icon={<BotAvatar bot={{ name, color: "blue" }} state="happy" size={16} motion="none" motionKey={0} animated={false} />}
      label={name} summary={t("chat.bar.deleted")} ariaLabel={t("chat.line.botDeleted", { name })} />
  );
}
