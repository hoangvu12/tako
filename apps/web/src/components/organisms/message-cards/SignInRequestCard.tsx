import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, Hand } from "@/icons";

import type { ComputerHelpRef, SignInRequestCardData } from "../../../../../../packages/shared/wire";
import { signInOutcome } from "../../../../../../packages/shared/sign-in-request";
import { t } from "@/lib/i18n";
import { useSaveLoginFromCard, useSaveTarget } from "@/state/server-data/logins";
import { canWatchScreens, hasWatchableScreen, useIsThisPc } from "@/lib/devices";
import { useDevices } from "@/state/server-data/devices";
import { answerSignIn } from "@/lib/sign-in";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { useStore, type Bot, type Message } from "@/state/store";
import { AskCard, CardSettledRow, returnFocusToComposer } from "./AskCard";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { TextButton } from "@/components/atoms/TextButton";
import { Button } from "@/components/atoms/Button";
import { Icon } from "@/components/atoms/icons/Icon";
import { SignInScreen, signInScreenPath } from "./SignInScreen";
import { LoginForm } from "@/components/organisms/keys/LoginForm";
import { friendlyError } from "@/lib/plain-error";
import { motionReduced } from "@/lib/ghost-exit";
import { SCREEN_GROW_MS } from "@/components/organisms/computers/ComputerFullscreen";
import { useSignInTakeover } from "./SignInTakeover";
import { useOpenDeviceScreen } from "@/components/organisms/computers/use-open-device-screen";

// Security: a saved login is encrypted on the server and filled by fill_login; neither the bot nor any screen ever gets
// it back.

const SOURCE = {
  browser: "signIn.source.browser",
  cloud: "botPanel.tab.computer",
  local: "botPanel.tab.computer",
} as const;

const TAKE_OVER_HINT = {
  browser: "signIn.where.browser",
  cloud: "signIn.where.cloud",
} as const;

type CardProps = {
  botId: string;
  botName: string;
  color?: Bot["color"];
  threadId: string;
  message: Message;
};

function useSettleMotion(settled: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const was = useRef(settled);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    height.current = node.getBoundingClientRect().height;
    const watch = new ResizeObserver(([entry]) => { if (entry) height.current = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height; });
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node || was.current === settled) return;
    was.current = settled;
    const from = height.current;
    const to = node.getBoundingClientRect().height;
    if (!from || Math.abs(from - to) < 1) return;
    const timing = { duration: SCREEN_GROW_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
    const motion = motionReduced()
      ? node.animate([{ opacity: 0 }, { opacity: 1 }], timing)
      : node.animate([{ height: `${from}px`, opacity: 0.5, overflow: "clip" }, { height: `${to}px`, opacity: 1, overflow: "clip" }], timing);
    return () => motion.cancel();
  }, [settled]);
  return box;
}

export function SignInRequestCard({ botId, botName, threadId, message }: CardProps) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const card = message.signIn!;
  const [pending, setPending] = useState<"done" | "cancel" | null>(null);
  const [wantsToSave, setWantsToSave] = useState(false);
  const [alsoThere, setAlsoThere] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const error = localError ?? card.error;
  const outcome = signInOutcome(card);
  const ref = { botId, threadId, messageId: message.id, place: card.place };
  const isThisPc = useIsThisPc(card.computer?.deviceId);
  const { value: target, failed: hasNoTarget } = useSaveTarget(wantsToSave ? ref : null);
  const saveLogin = useSaveLoginFromCard(ref);
  const saving = wantsToSave && (target !== null || hasNoTarget);

  const startSaving = () => {
    setWantsToSave(true);
    setAlsoThere(false);
  };

  const answer = async (choice: "done" | "cancel") => {
    if (pending) return;
    setPending(choice);
    setLocalError(null);
    try {
      await answerSignIn(ref, choice);
      returnFocusToComposer();
    } catch (cause) {
      answerFailed(ref, () => setLocalError(friendlyError(cause)));
    } finally {
      setPending(null);
    }
  };

  const [frame, setFrame] = useState<string | null>(null);
  const control = useSignInTakeover({ botId, threadId, name: botName, place: card.place, poster: frame, onDone: () => answer("done") });

  const stopped = card.stopped === true;
  const box = useSettleMotion(Boolean(card.answeredInChat || card.superseded || stopped || outcome));
  const wrap = (node: ReactNode) => <div ref={box} data-sign-in-card="">{node}</div>;
  const source = { icon: <Icon name={card.place === "browser" ? "browser" : "laptop"} size={12} />, label: isThisPc ? t("signIn.source.local") : card.computer?.name ?? t(SOURCE[card.place]) };
  const instruction = t(card.check ? "signIn.humanCheck" : "signIn.instruction", { site: card.site });
  const settledLabel = card.check ? t("signIn.checkLabel", { site: card.site }) : instruction;
  const settled = (status: string, more: { tone?: "done" | "closed" | "stopped" | "failed"; detail?: ReactNode; action?: ReactNode } = {}) => (
    <CardSettledRow ariaLabel={t(card.check ? "signIn.cardLabelCheck" : "signIn.cardLabel", { name: botName, site: card.site })} icon={source.icon} label={source.label}
      summary={`${status} · ${settledLabel}`} title={status} detail={more.detail ?? settledLabel} tone={more.tone} action={more.action} />
  );

  if (card.answeredInChat) return wrap(settled(t("signIn.answeredInChat")));
  if (card.superseded || (stopped && !outcome)) {
    return wrap(settled(t(card.superseded ? "signIn.superseded" : "chat.turnStopped"), { tone: card.superseded ? "closed" : "stopped" }));
  }

  if (outcome) {
    const retry = !card.resumed && !stopped && error ? (
      <TextButton look="accent" onClick={() => void answer(outcome === "done" ? "done" : "cancel")} busy={pending !== null}>
        {t("signIn.retry")}
      </TextButton>
    ) : undefined;
    const status = card.savedLogin ? t("signIn.status.saved") : t(outcome === "done" ? "signIn.status.done" : "signIn.skipped");
    const what = card.savedLogin
      ? t("signIn.settled.saved", { site: card.savedLogin })
      : card.check ? t(outcome === "done" ? "signIn.settled.checkCleared" : "signIn.settled.checkSkipped", { site: card.site })
        : t(outcome === "done" ? "signIn.settled.done" : "signIn.settled.cancelled", { site: card.site });
    const after = card.resumed ? t("signIn.settled.resumed", { name: botName }) : stopped ? t("chat.turnStopped") : error ? t("signIn.settled.failed") : t("signIn.settled.waiting");
    return wrap(settled(status, {
      tone: error && !card.resumed && !stopped ? "failed" : outcome === "cancelled" ? "closed" : "done",
      action: retry,
      detail: <>
        <span>{what} · {after}</span>
        {error && <span role="alert" className="mt-1 block text-[13px] leading-[18px] text-danger">{error}</span>}
      </>,
    }));
  }

  const whichBrowser = card.computer && (isThisPc ? t("signIn.where.local", { name: botName }) : t("signIn.where.device", { name: botName, computer: card.computer.name }));
  const open = () => {
    if (card.place === "cloud") void control.open();
    else dispatch({ type: "openSignIn", botId, messageId: message.id, url: card.url, site: card.site, place: card.place });
  };
  const canSave = card.place === "browser" || card.place === "local";
  let pageHost = card.site;
  try { pageHost = new URL(card.url).hostname; } catch {}
  const screen = saving ? null : signInScreenPath(card.place, botId, threadId);
  const inControl = control.here;
  const shownError = control.error ?? error;
  return wrap(
    <AskCard
      ariaLabel={t(card.check ? "signIn.cardLabelCheck" : "signIn.cardLabel", { name: botName, site: card.site })}
      source={source}
      media={saving ? null : control.media ?? (screen && <SignInScreen path={screen} name={botName} onOpen={open} onFrame={setFrame} disabled={pending !== null || control.taking} busy={control.taking} waking={control.waking} />)}
      title={t("signIn.actionNeeded")}
      explanation={<>
        <span dir="ltr" className="break-all" data-testid="sign-in-site">{instruction}</span>
        {card.reason && <span className="block"><bdi dir="auto">{card.reason}</bdi></span>}
        {whichBrowser && <span className="block"><bdi dir="auto">{whichBrowser}</bdi></span>}
        {shownError && <span role="alert" className="mt-1 block text-[13px] leading-[18px] text-danger">{shownError}</span>}
      </>}
      footer={saving ? undefined : inControl ? <>
        <Button size="card" onClick={() => void answer("cancel")} busy={pending === "cancel"} disabled={pending !== null || control.finishing} title={t("signIn.skipHint", { name: botName })}>
          {t("signIn.skip")}
        </Button>
        {!control.expanded && (
          <Button size="card" onClick={control.expand} disabled={pending !== null || control.finishing}>
            {t("computer.open")}
          </Button>
        )}
        <Button size="card" look="primary" data-sign-in-done="" onClick={() => void control.done()} busy={pending === "done" || control.finishing} disabled={pending !== null}>
          {t("computer.done")}
        </Button>
      </> : <>
        {canSave && (
          <Button size="card" look="quiet" onClick={startSaving} disabled={pending !== null || wantsToSave} className="-ms-4 me-auto">
            {t("signIn.saveLogin")}
          </Button>
        )}
        <Button size="card" onClick={() => void answer("cancel")} busy={pending === "cancel"} disabled={pending !== null} title={t("signIn.skipHint", { name: botName })}>
          {t("signIn.skip")}
        </Button>
        <Button size="card" onClick={() => void answer("done")} busy={pending === "done"} disabled={pending !== null}>
          {t("computer.done")}
        </Button>
        {card.place === "local" ? card.computer && canWatchScreens() && <OpenComputer computer={card.computer} disabled={pending !== null} /> : (
          <Button size="card" look="primary" data-sign-in-take-over="" onClick={open} busy={control.taking} disabled={pending !== null} title={t(TAKE_OVER_HINT[card.place], { name: botName })}>
            {t("signIn.takeOver")}
          </Button>
        )}
      </>}
    >
      {saving && (
        <div data-testid="sign-in-save">
          <p className="mb-2 text-[13px] leading-snug text-ink-secondary">{t("signIn.save.note", { name: botName, site: target?.site ?? pageHost })}</p>
          <LoginForm submitLabel={t("signIn.save.submit")} autoFocus onCancel={() => setWantsToSave(false)}
            onSubmit={async (fields) => {
              try {
                await saveLogin(fields, alsoThere ? target?.signInHost : undefined);
              } catch (cause) {
                return answerFailed(ref, () => { throw cause; });
              }
              setWantsToSave(false);
              returnFocusToComposer();
            }}>
            {target?.signInHost && (
              <ChoiceLabel data-testid="sign-in-save-elsewhere" box={<Checkbox checked={alsoThere} onCheckedChange={setAlsoThere} />}>
                <span dir="auto">{t("signIn.save.elsewhere", { host: target.signInHost })}</span>
              </ChoiceLabel>
            )}
          </LoginForm>
        </div>
      )}
    </AskCard>
  );
}

function OpenComputer({ computer, disabled }: { computer: NonNullable<SignInRequestCardData["computer"]>; disabled: boolean }) {
  const openScreen = useOpenDeviceScreen();
  const device = useDevices().value?.devices.find(({ id }) => id === computer.deviceId);
  if (!device || device.self || !hasWatchableScreen(device)) return null;
  return (
    <Button size="card" look="primary" data-sign-in-take-over="" onClick={() => openScreen(device)} disabled={disabled} title={t("chat.openComputer", { name: device.name })}>
      {t("signIn.open")}
    </Button>
  );
}

export function SignInBanner({
  help,
  askerName,
  takeControl,
  onError,
  onSettled,
}: {
  help: ComputerHelpRef;
  askerName: string;
  takeControl?: { onClick: () => void; disabled?: boolean; pending?: boolean };
  onError?: (message: string | null) => void;
  onSettled?: () => void;
}) {
  const answerFailed = useAnswerFailed();
  const [pending, setPending] = useState<"done" | "cancel" | null>(null);
  const answer = async (choice: "done" | "cancel") => {
    if (pending) return;
    setPending(choice);
    onError?.(null);
    try { await answerSignIn(help, choice); onSettled?.(); }
    catch (cause) { answerFailed(help, () => onError?.(friendlyError(cause))); }
    finally { setPending(null); }
  };
  return (
    <div className="mt-3 text-start" data-testid="sign-in-banner">
      <div className="text-[13px] leading-relaxed text-warning">
        <b>{askerName}</b> {t(help.check ? "signIn.bannerCheck" : "signIn.banner", { site: help.site })}
      </div>
      <div className="mt-2 flex gap-2">
        {takeControl && (
          <Button look="primary" icon={<Hand />}
            onClick={takeControl.onClick}
            busy={takeControl.pending} disabled={takeControl.disabled} className="flex-1">
            {t("computer.takeControl")}
          </Button>
        )}
        <Button
          look={takeControl ? "secondary" : "primary"}
          icon={<Check />}
          onClick={() => void answer("done")}
          busy={pending === "done"}
          disabled={pending !== null}
          className={takeControl ? undefined : "flex-1"}
        >
          {t("signIn.done")}
        </Button>
        <Button
          onClick={() => void answer("cancel")}
          busy={pending === "cancel"}
          disabled={pending !== null}
        >
          {t("signIn.cancel")}
        </Button>
      </div>
    </div>
  );
}
