import { X } from "@/icons";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, ApiError, currentTaskBot, useStore, type Message } from "@/state/store";
import { isRecord, type JsonValue } from "../../../../../../packages/shared/json";
import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { randomUuid } from "@/lib/random-uuid";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useAnswerFailed, type AnswerFailed } from "@/lib/use-answer-failed";
import { UI_INPUTS, UI_ROOT_SCOPE, uiButtonLink, uiChildIds, uiDeclines, uiFailedCheck, uiInputWrite, uiPickOne, uiRecords, uiString, uiTapAnswers, type UiCardPayload, type UiComponent, type UiScope } from "../../../../../../packages/shared/ui-card";
import { TextButton } from "@/components/atoms/TextButton";
import { ASK_CARD, AskSettledLine, choiceLetter, returnFocusToComposer } from "@/components/organisms/message-cards/AskCard";
import { AnsweredQuestion } from "@/components/organisms/message-cards/QuestionCard";
import { ANSWERED } from "./CardFields";
import { tapKey, UiNode } from "./UiCardNodes";
import { Problem } from "@/components/molecules/Problem";

export function UiCardMessage({ botId, threadId, message }: { botId: string; threadId?: string; message: Message }) {
  const answerFailed = useAnswerFailed();
  const [refusal, setRefusal] = useState<{ version: number; text: string }>();
  if (!message.ui) return null;
  const notice = refusal?.version === message.ui.version ? refusal.text : undefined;
  return <UiCard key={message.ui.version} botId={botId} threadId={threadId} messageId={message.id} card={message.ui} name={message.text?.split("\n")[0]} notice={notice} onStale={setRefusal} answerFailed={answerFailed} />;
}

const SAVE_AFTER_MS = 400;

const sendsOnTap = (component: UiComponent) => component.component === "Button" && isRecord(component.action) && component.action.event !== undefined;

type Entry = { componentId: string; scope: UiScope; value: JsonValue };

const latestCard = (error: unknown): Message | undefined =>
  error instanceof ApiError && isRecord(error.body?.message) ? error.body.message as unknown as Message : undefined;

const boundPath = (card: UiCardPayload, componentId: string): unknown => {
  const input = card.components.find((component) => component.id === componentId && UI_INPUTS.has(component.component));
  return input && isRecord(input.value) ? input.value["@path"] : undefined;
};

const stillBound = (from: UiCardPayload, to: UiCardPayload, entries: readonly Entry[]) =>
  entries.every(({ componentId }) => boundPath(from, componentId) !== undefined && boundPath(to, componentId) === boundPath(from, componentId));

const entered = (card: UiCardPayload, entries: readonly Entry[]): UiCardPayload => ({
  ...card,
  dataModel: entries.reduce((data, { componentId, scope, value }) => {
    const written = uiInputWrite({ components: card.components, dataModel: data }, { componentId, value, ...(scope.path ? { scope: scope.path } : {}) });
    return written.ok ? written.value : data;
  }, card.dataModel),
});

function UiCard({ botId, threadId, messageId, card: stored, name, notice, onStale, answerFailed }: {
  botId: string; threadId?: string; messageId: string; card: UiCardPayload; name?: string; notice?: string; onStale(refusal: { version: number; text: string }): void; answerFailed: AnswerFailed;
}) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const botBusy = Boolean(bot && currentTaskBot(bot, threadId).busy);
    const [dataModel, setDataModel] = useState(stored.dataModel);
  const { settled } = stored;
  const isSettled = settled !== undefined;
  const components = useMemo(() => new Map(stored.components.filter((component) => !isSettled || !sendsOnTap(component)).map((component) => [component.id, component])), [stored.components, isSettled]);
  const card = useMemo((): UiCardPayload => (stored.settled ? { ...stored, done: true } : { ...stored, dataModel }), [stored, dataModel]);
  const picker = useMemo(() => uiPickOne(card), [card]);
  const [details, setDetails] = useState(false);
  const answering = useRef(false);
  const retry = useRef<{ key: string; sendId: string }>(undefined);
  const uid = useId();
  const [pending, setPending] = useState<string>();
  const [accepted, setAccepted] = useState(false);
  const [problem, setProblem] = useState(notice);
  const [imagesAllowed, setImagesAllowed] = useState(false);
  const sending = useRef(false);
  const turnSeen = useRef(false);
  const mounted = useRef(true);
  const unsaved = useRef(new Map<string, Entry>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saved = useRef<Promise<string | undefined>>(Promise.resolve(undefined));

  const owner = threadId ?? bot?.threadId;
  const failed = (error: unknown) => {
    const latest = latestCard(error);
    const failure = error instanceof ApiError && error.message ? friendlyError(error) : t("widget.sendFailed");
    if (latest?.ui && owner) {
      onStale({ version: latest.ui.version, text: failure });
      dispatch({ type: "messagePatched", threadId: owner, message: latest });
    }
    return failure;
  };

  const save = () => {
    clearTimeout(timer.current);
    const write = ({ componentId, scope, value }: Entry, version: number) => api(`/api/bots/${botId}/ui-input`, {
      method: "POST",
      body: JSON.stringify({ threadId, uiInput: { messageId, componentId, version, value, ...(scope.path ? { scope: scope.path } : {}) } }),
    });
    saved.current = saved.current.then(async () => {
      const taken = [...unsaved.current];
      const entries = taken.map(([, entry]) => entry);
      unsaved.current.clear();
      const failedFrom = (index: number, error: unknown) => {
        if (!latestCard(error)?.ui) unsaved.current = new Map([...taken.slice(index), ...unsaved.current]);
        return failed(error);
      };
      let rebased: { message: Message; ui: UiCardPayload; entries: Entry[] } | undefined;
      for (const [index, entry] of entries.entries()) {
        try {
          await write(entry, rebased?.ui.version ?? stored.version);
        } catch (error) {
          const latest = latestCard(error);
          const rest = entries.slice(index);
          if (rebased || !latest?.ui || !stillBound(stored, latest.ui, rest)) return failedFrom(index, error);
          rebased = { message: latest, ui: latest.ui, entries: rest };
          try {
            await write(entry, latest.ui.version);
          } catch (again) {
            return failedFrom(index, again);
          }
        }
      }
      if (rebased && owner) dispatch({ type: "messagePatched", threadId: owner, message: { ...rebased.message, ui: entered(rebased.ui, rebased.entries) } });
      return undefined;
    });
    void saved.current.then((failure) => { if (failure && mounted.current) setProblem(failure); });
    return saved.current;
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (unsaved.current.size) void saveRef.current();
    };
  }, []);

  const showEntered = (entry: Entry) => setDataModel((data) => entered({ ...stored, dataModel: data }, [entry]).dataModel);
  const enter = (componentId: string, scope: UiScope, value: JsonValue) => {
    setProblem(undefined);
    showEntered({ componentId, scope, value });
    unsaved.current.set(`${componentId}@${scope.path}`, { componentId, scope, value });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
  };
  useEffect(() => {
    if (pending === undefined) return;
    if (botBusy) turnSeen.current = true;
    else if (accepted && turnSeen.current) {
      setPending(undefined);
      setAccepted(false);
    }
  }, [botBusy, pending, accepted]);

  const wasSettled = useRef(isSettled);
  useEffect(() => {
    if (wasSettled.current && !isSettled) setDataModel(stored.dataModel);
    wasSettled.current = isSettled;
    if (!isSettled) return;
    setPending(undefined);
    setAccepted(false);
    if (!answering.current) return;
    answering.current = false;
    returnFocusToComposer();
  }, [isSettled]);

  const tap = (componentId: string, scope: UiScope, value?: JsonValue) => {
    if (sending.current) return false;
    const button = components.get(componentId)!;
    const unmet = uiFailedCheck(card, button, scope);
    setProblem(unmet && (unmet.message ?? t("uiCard.checkFailed")));
    if (unmet) return false;
    const link = uiButtonLink(card, button, scope);
    if (link) {
      if ("opens" in link) void openExternalLink(link.opens);
      return true;
    }
    sending.current = true;
    answering.current = uiTapAnswers(card, { componentId, scope: scope.path });
    const key = `${tapKey(componentId, scope)}\n${JSON.stringify(value ?? card.dataModel)}`;
    const sendId = retry.current?.key === key ? retry.current.sendId : randomUuid();
    retry.current = { key, sendId };
    turnSeen.current = false;
    setPending(tapKey(componentId, scope));
    void save().then((saveFailure) => saveFailure ?? api(`/api/bots/${botId}/messages`, {
      method: "POST",
      body: JSON.stringify({ threadId, sendId, uiAction: { messageId, componentId, version: card.version, ...(scope.path ? { scope: scope.path } : {}), ...(value !== undefined ? { value } : {}) } }),
    }).then(() => undefined, (error: unknown) => {
      if (error instanceof ApiError) retry.current = undefined;
      return failed(error);
    })).then((failure) => {
      sending.current = false;
      if (failure === undefined) {
        retry.current = undefined;
        setAccepted(true);
        return;
      }
      answering.current = false;
      answerFailed({ botId, threadId: owner ?? null, messageId }, () => {
        setPending(undefined);
        if (value !== undefined) setDataModel(stored.dataModel);
        setProblem(failure);
      });
    });
    return true;
  };

  const pick = (value: string) => {
    if (!picker || sending.current) return;
    showEntered({ componentId: picker.id, scope: UI_ROOT_SCOPE, value: [value] });
    tap(picker.id, UI_ROOT_SCOPE, [value]);
  };
  const root = components.get("root");
  const body = root?.component === "Card" ? uiChildIds(root)[0] ?? "root" : "root";
  const drawn = (
    <div role="group" aria-label={name || t("widget.aria.card")} aria-busy={pending !== undefined || undefined} data-ui-card={messageId} className="-mt-1 w-full max-w-[560px] text-start">
      <div className={cn("w-full overflow-hidden", ASK_CARD, card.done && ANSWERED)}>
        <div className="flex min-w-0 flex-col p-4">
          <UiNode id={body} scope={UI_ROOT_SCOPE} at={{ components, card, pending, tap, imagesAllowed, allowImages: () => setImagesAllowed(true), uid, enter, ...(picker ? { pickOne: { id: picker.id, isSending: pending !== undefined, pick } } : {}) }} />
        </div>
        <Problem at="inline" className="break-words px-4 pb-3.5">{problem}</Problem>
      </div>
      <span role="status" className="sr-only">{pending !== undefined ? t("widget.sending") : ""}</span>
    </div>
  );
  if (!settled) return drawn;
  if (picker?.id === settled.componentId) {
    const labels = uiRecords(picker.options).map((option) => uiString(option.label, UI_ROOT_SCOPE, stored.dataModel));
    const at = labels.indexOf(settled.label);
    return <AnsweredQuestion question={name ?? ""} answer={settled.label} letter={choiceLetter(at < 0 ? labels.length : at)} color={bot?.color} own={at < 0} />;
  }
  const detailsId = `${uid}-details`;
  return (
    <AskSettledLine
      ariaLabel={name || t("widget.aria.card")}
      icon={uiDeclines(stored, settled.componentId) ? <X size={13} /> : undefined}
      action={(
        <TextButton aria-expanded={details} aria-controls={detailsId} onClick={() => setDetails((open) => !open)}>
          {details ? t("question.hideDetails") : t("question.details")}
        </TextButton>
      )}
      detail={details && <div id={detailsId} className="mt-3">{drawn}</div>}
    >
      <span dir="auto">{settled.label}</span>
    </AskSettledLine>
  );
}
