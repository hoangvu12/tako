import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CircleAlert, X } from "@/icons";
import { useStore, type Message } from "@/state/store";
import { openExternalLink } from "@/lib/app-links";
import { phonePairingSettingsAction, withoutPhonePairing } from "@/lib/phone-pairing";
import { phoneAppEnabled } from "@/lib/feature-flags";
import { resolvedThreadTarget } from "@/lib/thread-target";
import { openThread } from "@/state/thread-navigation";
import { cn } from "@/lib/cn";
import { randomUuid } from "@/lib/random-uuid";
import { t } from "@/lib/i18n";
import {
  PHONE_PAIRING_ACTION, widgetActions, widgetChoiceRuns, widgetFields, widgetInitialValues, widgetScope, widgetString, type WidgetField, type WidgetNode, type WidgetOther, type WidgetPayload,
  type WidgetSettled, type WidgetValues,
} from "../../../../../../packages/shared/widget";
import { TextButton } from "@/components/atoms/TextButton";
import { ASK_CARD, AskSettledLine, choiceLetter, returnFocusToComposer } from "@/components/organisms/message-cards/AskCard";
import { AnsweredQuestion } from "@/components/organisms/message-cards/QuestionCard";
import { plainBotBubble } from "@/components/organisms/chat/chat-bubble";
import { ANSWERED, saysItIsWrong } from "./CardFields";
import { WidgetBody } from "./WidgetBody";
import { WIDGET_COMPACT_BELOW, widgetActionUrl, widgetThreadTarget, WidgetButton, WidgetFormProvider, WidgetGlyph, type WidgetForm } from "./WidgetControls";
import { kids } from "./widget-style";
import { forgetUnsent, keepUnsent, unsentAnswers, type Answers } from "./unsent-answers";
import { sendWidgetAction, type WidgetSendResult } from "./widget-send";

const WIDTH: Record<string, string> = { sm: "max-w-[360px]", md: "max-w-[440px]", lg: "max-w-[560px]", full: "max-w-[560px]" };
const SURFACE = `w-full overflow-hidden ${ASK_CARD}`;
const SENT_MS = 1600;

function labelledFields(node: WidgetNode, into = new Set<string>()): Set<string> {
  if (node.type === "Label" && typeof node.fieldName === "string") into.add(node.fieldName);
  for (const child of kids(node)) labelledFields(child, into);
  return into;
}

function isEmpty(field: WidgetField, values: WidgetValues, other: WidgetOther): boolean {
  if (Object.hasOwn(other, field.name)) return !other[field.name]!.trim();
  const value = values[field.name];
  return field.type === "Checkbox" ? value !== true : typeof value !== "string" || !value.trim();
}

export function WidgetMessage({ botId, threadId, message }: { botId: string; threadId?: string; message: Message }) {
  const payload = message.widget;
  if (!payload?.root) {
    return message.text
      ? <div data-chat-bubble="simple" className={plainBotBubble()}>{message.text}</div>
      : null;
  }
  return <WidgetCard key={payload.rev ?? 0} botId={botId} threadId={threadId} messageId={message.id} payload={payload} />;
}

function WidgetCard({ botId, threadId, messageId, payload }: { botId: string; threadId?: string; messageId: string; payload: WidgetPayload }) {
  const root = useMemo(() => (phoneAppEnabled() ? payload.root : withoutPhonePairing(payload.root)), [payload.root]);
  const { state, dispatch, flushBotPatches } = useStore();
  const botColor = state.bots?.find((candidate) => candidate.id === botId)?.color;
  const [settledHere, setSettledHere] = useState<WidgetSettled>();
  const [rowSpoke, setRowSpoke] = useState(false);
  if (payload.settled !== undefined && !rowSpoke) setRowSpoke(true);
  const settled = payload.settled ?? (rowSpoke ? undefined : settledHere);
  const isSettled = settled !== undefined;
  const uid = useId();
  const frame = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  const watch = useCallback((element: HTMLDivElement | null) => {
    frame.current = element;
    if (!element) return;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      if (width > 0) setCompact(width < WIDGET_COMPACT_BELOW);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const cardId = `${messageId}@${payload.rev ?? 0}`;
  const [answers, setAnswers] = useState(() => unsentAnswers(cardId));
  useEffect(() => {
    if (isSettled) forgetUnsent(cardId);
    else keepUnsent(cardId, answers);
  }, [answers, cardId, isSettled]);
  const [pending, setPending] = useState<string>();
  const [sent, setSent] = useState<string>();
  const [problem, setProblem] = useState<{ text: string; field?: string }>();
  const [details, setDetails] = useState(false);
  const [imagesAllowed, setImagesAllowed] = useState(false);
  const retry = useRef<{ key: string; sendId: string }>(undefined);
  const answering = useRef(false);
  const sendingNow = useRef(false);
  const sentTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(sentTimer.current), []);
  useEffect(() => {
    if (!isSettled) return;
    setPending(undefined);
    if (!answering.current) return;
    answering.current = false;
    returnFocusToComposer();
  }, [isSettled]);

  const actions = useMemo(() => new Map(widgetActions(root).map((entry) => [entry.ref, entry])), [root]);
  const fields = useMemo(() => new Map(widgetFields(root).map((field) => [field.name, field])), [root]);
  const labelled = useMemo(() => labelledFields(root), [root]);
  const choices = useMemo(() => new Map(widgetChoiceRuns(root).flatMap((run) => run.map((ref) => [ref, run] as const))), [root]);
  const values = useMemo(() => ({ ...widgetInitialValues(root), ...answers.values, ...settled?.values }), [root, answers, settled]);
  const other = settled ? settled.other ?? {} : answers.other;

  const press = (ref: string) => {
    const entry = actions.get(ref);
    if (!entry || sendingNow.current || pending !== undefined) return;
    if (entry.client) {
      if (entry.action.type === PHONE_PAIRING_ACTION) dispatch(phonePairingSettingsAction());
      const url = widgetActionUrl(entry);
      if (url) void openExternalLink(url).catch(() => {});
      const target = resolvedThreadTarget(widgetThreadTarget(entry), state);
      if (target) openThread(dispatch, target, state);
      return;
    }
    if (settled) return;
    let sending: WidgetValues | undefined;
    let sendingOther: WidgetOther | undefined;
    if (entry.tone !== "cancel") {
      const scope = widgetFields(widgetScope(root, ref), root);
      const empty = entry.tone ? scope.find((field) => field.node.required === true && isEmpty(field, values, other)) : undefined;
      if (empty) {
        setProblem({ text: t("widget.required", { label: empty.label }), field: empty.name });
        const where = Object.hasOwn(other, empty.name) ? "data-widget-other" : "data-widget-field";
        frame.current?.querySelector<HTMLElement>(`[${where}="${empty.name}"]`)?.focus();
        return;
      }
      const wrong = scope.filter((field) => field.type === "Input")
        .map((field) => frame.current?.querySelector<HTMLInputElement>(`input[data-widget-field="${field.name}"]`))
        .find((input) => input && saysItIsWrong(input));
      if (wrong) {
        setProblem(undefined);
        wrong.focus();
        return;
      }
      const typed = scope.filter((field) => Object.hasOwn(other, field.name) && other[field.name]!.trim());
      sending = Object.fromEntries(scope.map((field) => [field.name, Object.hasOwn(other, field.name) ? "" : values[field.name] ?? (field.type === "Checkbox" ? false : "")]));
      if (typed.length) sendingOther = Object.fromEntries(typed.map((field) => [field.name, other[field.name]!]));
    }
    const key = `${ref}\n${JSON.stringify(sending ?? null)}\n${JSON.stringify(sendingOther ?? null)}`;
    const sendId = retry.current?.key === key ? retry.current.sendId : randomUuid();
    retry.current = { key, sendId };
    sendingNow.current = true;
    answering.current = entry.tone !== undefined;
    setRowSpoke(false);
    setSettledHere(undefined);
    setProblem(undefined);
    setSent(undefined);
    setPending(ref);
    const unsaved = (): WidgetSendResult => ({ ok: false, refused: false });
    void flushBotPatches(botId).then(() => sendWidgetAction({ botId, threadId, messageId, ref, rev: payload.rev ?? 0, values: sending, other: sendingOther, sendId }), unsaved).then((result) => {
      sendingNow.current = false;
      if (!result.ok) {
        if (result.refused) retry.current = undefined;
        answering.current = false;
        setPending(undefined);
        setProblem({ text: result.error ?? t("widget.sendFailed") });
        return;
      }
      retry.current = undefined;
      if (entry.tone) {
        setSettledHere({ ref, label: entry.label, tone: entry.tone, at: Date.now(), sendId, ...(sending ? { values: sending } : {}), ...(sendingOther ? { other: sendingOther } : {}) });
        return;
      }
      setPending(undefined);
      setSent(ref);
      window.clearTimeout(sentTimer.current);
      sentTimer.current = window.setTimeout(() => setSent(undefined), SENT_MS);
    });
  };

  const answer = (name: string, change: (current: Answers) => Answers) => {
    setAnswers(change);
    if (problem?.field === name) setProblem(undefined);
  };

  const errorId = `${uid}-problem`;
  const title = widgetString(root, "title");
  const caption = widgetString(root, "caption");
  const meta = widgetString(root, "meta");
  const status = root.status && typeof root.status === "object" ? root.status as { text?: unknown; icon?: unknown } : {};
  const statusText = typeof status.text === "string" ? status.text : undefined;
  const headed = Boolean(title || caption || meta || statusText);
  const name = title ?? statusText ?? t("widget.aria.card");
  const form: WidgetForm = {
    uid,
    values,
    setValue: (name, value) => {
      answer(name, ({ values, other: { [name]: _dropped, ...rest } }) => ({ values: { ...values, [name]: value }, other: rest }));
    },
    other,
    chooseOther: (name) => {
      answer(name, ({ values, other }) => ({ values: { ...values, [name]: "" }, other: { ...other, [name]: other[name] ?? "" } }));
    },
    setOther: (name, text) => {
      answer(name, ({ values, other }) => ({ values, other: { ...other, [name]: text } }));
    },
    locked: isSettled || pending !== undefined,
    invalid: problem?.field,
    errorId,
    fields,
    actions,
    pendingRef: pending,
    sentRef: sent,
    press,
    imagesAllowed,
    allowImages: () => setImagesAllowed(true),
    labelled,
    compact,
    name: title ?? statusText ?? "",
    choices,
  };
  const confirm = actions.get("confirm");
  const cancel = actions.get("cancel");

  const card = (
    <WidgetFormProvider value={form}>
      <div
        ref={watch}
        role="group"
        aria-label={name}
        aria-busy={pending !== undefined || undefined}
        data-widget={messageId}
        data-widget-state={settled ? "settled" : pending !== undefined ? "sending" : "live"}
        data-widget-compact={compact || undefined}
        className={cn("w-full text-start", WIDTH[widgetString(root, "size") ?? "lg"] ?? WIDTH.lg)}
      >
        <div className={cn(SURFACE, (settled || pending !== undefined) && ANSWERED)}>
          {headed && (
            <div className={cn("flex items-start gap-3 px-4 pt-3.5", kids(root).length ? "pb-3" : "pb-3.5")}>
              <div className="min-w-0 flex-1">
                {statusText && (
                  <p className={cn("flex items-center gap-1.5 text-label font-semibold text-ink-secondary", (title || caption) && "mb-1")}>
                    {typeof status.icon === "string" && <WidgetGlyph name={status.icon} size={14} />}
                    <bdi dir="auto" className="min-w-0 truncate">{statusText}</bdi>
                  </p>
                )}
                {title && <div title={title} className="truncate text-lead font-semibold text-ink"><bdi dir="auto">{title}</bdi></div>}
                {caption && <div dir="auto" className="text-body text-ink-secondary">{caption}</div>}
              </div>
              {meta && <span dir="auto" className="mt-1 shrink-0 whitespace-nowrap text-small tabular-nums text-ink-tertiary">{meta}</span>}
            </div>
          )}
          <WidgetBody root={root} headed={headed} />
          {problem && (
            <div id={errorId} role="alert" className="mx-4 flex items-start gap-2 border-t border-transparent pb-3.5 pt-3 text-label text-danger">
              <CircleAlert aria-hidden="true" size={14} className="mt-0.5 shrink-0" />
              <span dir="auto" className="min-w-0 break-words">{problem.text}</span>
            </div>
          )}
        </div>
        {!settled && (confirm || cancel) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {confirm && <WidgetButton actionRef="confirm" label={confirm.label} look="primary" />}
            {cancel && <WidgetButton actionRef="cancel" label={cancel.label} look="outline" />}
          </div>
        )}
        <span role="status" className="sr-only">{pending !== undefined ? t("widget.sending") : sent !== undefined ? t("widget.sent") : ""}</span>
      </div>
    </WidgetFormProvider>
  );

  if (!settled) return card;
  const run = choices.get(settled.ref);
  if (run) {
    return <AnsweredQuestion question={title ?? caption ?? name} answer={settled.label} letter={choiceLetter(run.indexOf(settled.ref))} color={botColor} own={false} />;
  }
  const detailsId = `${uid}-details`;
  return (
    <AskSettledLine
      ariaLabel={name}
      icon={settled.tone === "cancel" ? <X size={13} /> : undefined}
      action={(
        <TextButton aria-expanded={details} aria-controls={detailsId} onClick={() => setDetails((open) => !open)}>
          {details ? t("question.hideDetails") : t("question.details")}
        </TextButton>
      )}
      detail={details && <div id={detailsId} className="mt-2">{card}</div>}
    >
      <span dir="auto">{settled.label}</span>
    </AskSettledLine>
  );
}
