import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Copy, X } from "@/icons";
import { openSignInPage } from "@/lib/app-links";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { installFailedText } from "@/lib/install-failure";
import { useOtherDevice } from "@/lib/other-device";
import { trail } from "@/lib/trail";
import { useSignInRequests } from "@/state/server-data/ai-apps";
import { useStore } from "@/state/store";
import { TextField } from "@/components/atoms/TextField";
import { TextButton } from "@/components/atoms/TextButton";
import { Spinner } from "@/components/atoms/Spinner";
import { Progress } from "@/components/atoms/Progress";
import { Pressable } from "@/components/atoms/Pressable";
import { Button } from "@/components/atoms/Button";
import { StageSwap } from "@/components/molecules/ConnectMotion";
import { ConnectFlow, measured, type ConnectInstance, type ConnectState, type ConnectTarget, type InstallProgress } from "@/components/organisms/onboarding/connect-flow";

export function siteName(driverKind: string): string {
  switch (driverKind) {
    case "codex": return "ChatGPT";
    case "claudeAgent": return "Claude";
    case "grokAgent": return "Grok";
    case "copilotAgent": return "GitHub";
    case "cursorAgent": return "Cursor";
    case "kimiAgent": return "Kimi";
    case "antigravityAgent": case "geminiAgent": return "Google";
    default: return "";
  }
}

export function useConnectFlow() {
  const { dispatch, refreshModels } = useStore();
  const { ask, listAgain } = useSignInRequests();
  const elsewhere = useOtherDevice() !== null;
  const flow = useMemo(() => new ConnectFlow({
    api: async <Reply,>(path: string, init?: Parameters<typeof ask>[1]) => {
      const answer = await ask<Reply & { sameMachine?: boolean }>(path, init);
      return elsewhere && answer?.sameMachine ? { ...answer, sameMachine: false } : answer;
    },
    refresh: async (onlyEngine) => {
      const instances = await listAgain(onlyEngine);
      dispatch({ type: "instances", instances });
      return instances as unknown as ConnectInstance[];
    },
    open: openSignInPage,
    ...(window.takoDesktop?.authRelay ? { relay: window.takoDesktop.authRelay } : {}),
    trail: (ev, fields) => trail(ev, fields),
  }), [dispatch, ask, listAgain, elsewhere]);
  const [state, setState] = useState<ConnectState>(flow.state);
  const models = useRef(refreshModels);
  models.current = refreshModels;
  useEffect(() => flow.subscribe((next) => {
    setState(next);
    if (next.stage === "connected" && !next.reused) {
      void models.current(flow.instance).catch(() => {});
    }
  }), [flow]);
  useEffect(() => () => flow.cancel(), [flow]);
  return {
    state,
    target: flow.target,
    start: (target: ConnectTarget) => flow.start(target),
    cancel: () => flow.cancel(),
    retry: () => flow.retry(),
    openAgain: () => flow.openAgain(),
    submit: (code: string) => flow.submit(code),
  };
}

export type ConnectFlowHandle = ReturnType<typeof useConnectFlow>;

function useSeconds(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1_000));
}

export function PasteSlot({ name, onSubmit, problem = null, guide = "" }: { name: string; onSubmit: (code: string) => void; problem?: string | null; guide?: string }) {
  const [code, setCode] = useState("");
  const guideId = useId();
  const label = t("onboarding.meet.paste", { name });
  return (
    <form data-sign-in="paste" className="flex w-[288px] max-w-full flex-col items-center gap-2" onSubmit={(event) => { event.preventDefault(); onSubmit(code); }}>
      {guide && <p id={guideId} data-connect-guide="" className="m-0 mb-1 w-[360px] max-w-[90vw] text-center text-[14px] leading-5 text-ink">{guide}</p>}
      <TextField size="card" autoFocus value={code} onValueChange={setCode} aria-label={label} aria-describedby={guide ? guideId : undefined} placeholder={label} wrong={Boolean(problem)} spellCheck={false} autoCorrect="off" autoCapitalize="off" />
      {problem && <p role="alert" data-paste-problem="" className="m-0 max-w-[400px] text-center text-[13px] leading-[18px] text-danger">{problem}</p>}
      <Button type="submit" disabled={!code.trim()}>{t("onboarding.meet.pasteSubmit")}</Button>
    </form>
  );
}

function Busy({ label, hint, seconds }: { label: string; hint?: string | null; seconds: number }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-1 text-center">
      <p className="m-0 flex items-center gap-2 text-[14px] leading-5 text-ink">
        <Spinner />
        {label}
        {seconds >= 5 && <span className="tabular-nums text-ink-tertiary">{t("connect.elapsed", { seconds })}</span>}
      </p>
      {hint && <p className="m-0 max-w-[360px] text-[12px] leading-4 text-ink-secondary">{hint}</p>}
    </div>
  );
}

const MB = 1024 * 1024;

export function InstallBusy({ label, progress, align = "center" }: { label: string; progress: InstallProgress & { total: number }; align?: "center" | "start" }) {
  const setup = progress.phase === "setup";
  const fraction = setup ? 1 : progress.received / progress.total;
  const percent = Math.min(99, Math.floor(fraction * 100));
  const totalMb = Math.max(1, Math.round(progress.total / MB));
  const detail = setup ? t("connect.stage.settingUp") : t("connect.stage.downloaded", { received: Math.min(totalMb, Math.floor(progress.received / MB)), total: totalMb });
  return (
    <div role="status" aria-live="polite" className={align === "start" ? "flex flex-col items-start gap-1 text-left" : "flex flex-col items-center gap-1 text-center"}>
      <p className="m-0 flex items-center gap-2 text-[14px] leading-5 text-ink">
        <Spinner />
        {label}
        {!setup && <span className="tabular-nums text-ink-tertiary">{t("connect.stage.percent", { percent })}</span>}
      </p>
      <Progress label={label} value={setup ? 100 : percent} valueText={detail} className="my-1 w-[200px]" />
      <p className="m-0 text-[12px] leading-4 tabular-nums text-ink-secondary">{detail}</p>
    </div>
  );
}

const STILL_WAITING_AFTER = 20;
const OTHER_WAY_AFTER = 45;
function WaitHelp({ guide, seconds }: { guide: string; seconds: number }) {
  return (
    <div className="flex max-w-[380px] flex-col items-center gap-1 text-center">
      {guide && <p data-connect-guide="" className="m-0 text-[12px] leading-4 text-ink-secondary">{guide}</p>}
      {seconds >= STILL_WAITING_AFTER && <p data-connect-still="" className="m-0 text-[12px] leading-4 text-ink-tertiary tabular-nums">{t("connect.stillWaiting", { seconds })}</p>}
    </div>
  );
}
function OtherWay({ seconds, onTrouble }: { seconds: number; onTrouble?: () => void }) {
  if (!onTrouble || seconds < OTHER_WAY_AFTER) return null;
  return <Button look="quiet" onClick={onTrouble} data-connect-other="">{t("connect.trouble")}</Button>;
}

const linkText = (link: string, withPath: boolean) => {
  try {
    const url = new URL(link);
    return withPath ? `${url.host}${url.pathname === "/" ? "" : url.pathname}` : url.host;
  } catch { return link; }
};

function CodeStep({ code, site, link, onOpen, cancel, guide, seconds, onTrouble, opened = true }: { code: string | null; site: string; link: string | null; onOpen: (() => void) | null; cancel: React.ReactNode;
  guide: string; seconds: number; onTrouble?: () => void; opened?: boolean }) {
  const { state, copy } = useCopyFeedback(code ?? "");
  const copied = state === "copied";
  const waiting = <div role="status" aria-live="polite" className="flex items-center gap-2 text-[13px] leading-[18px] text-ink-secondary">
    <Spinner />
    {code ? t("connect.stage.waiting") : t("connect.stage.finishInBrowser", { site })}
  </div>;
  if (!code) return <>
    {waiting}
    <WaitHelp guide={guide} seconds={seconds} />
    <div className="flex items-center gap-1.5">
      {link && onOpen && (opened
        ? <Button opensOutside onClick={onOpen}>{t("connect.openAgain")}</Button>
        : <Button look="primary" size="card" opensOutside onClick={onOpen} data-connect-open="">{t("connect.openSite", { site })}</Button>)}
      {cancel}
    </div>
    <OtherWay seconds={seconds} onTrouble={onTrouble} />
  </>;
  const [before, after = ""] = t("connect.stage.enterCode", { site: "\u0000" }).split("\u0000");
  return <>
    <Pressable onClick={copy} data-sign-in="code" aria-label={t("connect.copyCode")} className="rounded-xl bg-composer px-4 py-1.5 font-mono text-[20px] font-medium tracking-[0.12em] text-ink ready:hover:bg-fill-hover">{code}</Pressable>
    <p className="m-0 text-center text-[13px] leading-[18px] text-ink-secondary">
      {before}{link && onOpen
        ? <TextButton look="accent" onClick={onOpen} className="-mx-1.5">{linkText(link, true)}</TextButton>
        : site}{after}
    </p>
    <div className="flex items-center gap-1.5">
      <Button look="primary" size="card" icon={copied ? <Check /> : undefined} opensOutside={!copied} data-connect-copy="" onClick={() => { void copy(); onOpen?.(); }}>
        {copied ? t("connect.codeCopiedPaste", { site }) : onOpen ? t("connect.copyAndOpen", { site }) : t("connect.copyCode")}
      </Button>
      {cancel}
    </div>
    {waiting}
    <WaitHelp guide={guide} seconds={seconds} />
    <OtherWay seconds={seconds} onTrouble={onTrouble} />
  </>;
}

function CopyLinkButton({ link, prominent = false }: { link: string; prominent?: boolean }) {
  const { state, copy } = useCopyFeedback(link);
  return (
    <Button look={prominent ? "secondary" : "quiet"} icon={state === "copied" ? <Check /> : state === "failed" ? <X /> : <Copy />}
      onClick={copy}
      data-connect-copy-link=""
    >
      {t(state === "copied" ? "engineSetup.copied" : state === "failed" ? "common.copyFailed" : "connect.copyLink")}
    </Button>
  );
}

export function ConnectPanel({ flow, name, driverKind, onTrouble }: {
  flow: ConnectFlowHandle;
  name: string;
  driverKind: string;
  onTrouble?: () => void;
}) {
  const { state } = flow;
  const since = "since" in state ? state.since : null;
  const seconds = useSeconds(since);
  const site = siteName(driverKind) || name;
  const cancel = <Button onClick={flow.cancel} data-connect-cancel="">{t("common.cancel")}</Button>;

  let body: React.ReactNode;
  switch (state.stage) {
    case "idle":
      body = null;
      break;
    case "preparing":
      body = <><Busy label={t("connect.stage.preparing", { name })} seconds={seconds} />{cancel}</>;
      break;
    case "installing": {
      const hint = state.downloadBytes
        ? t("connect.stage.downloadSize", { name, mb: Math.max(1, Math.round(state.downloadBytes / MB)) })
        : t("connect.stage.download", { name });
      const progress = measured(state.progress);
      body = <>{progress
        ? <InstallBusy label={t("connect.stage.installing", { name })} progress={progress} />
        : <Busy label={t("connect.stage.installing", { name })} hint={hint} seconds={seconds} />}{cancel}</>;
      break;
    }
    case "opening":
      body = <><Busy label={t("connect.stage.opening", { name })} seconds={seconds} />{cancel}</>;
      break;
    case "confirming":
      body = <Busy label={t("connect.stage.confirming", { name })} seconds={seconds} />;
      break;
    case "connected":
      body = (
        <p role="status" className="m-0 flex items-center gap-1.5 text-[14px] leading-5 text-success">
          <Check size={14} strokeWidth={2.5} aria-hidden="true" className="connect-check-in" />{t("connect.stage.connected")}
        </p>
      );
      break;
    case "waiting":
      if (state.kind === "paste") {
        const manual = Boolean(state.manualOpen && state.link);
        const guideKey = manual && !state.opened
          ? "connect.guide.pasteChoice"
          : state.opened || !state.link
            ? "connect.guide.paste"
            : "connect.guide.pasteNotOpened";
        body = <>
          <PasteSlot name={name} onSubmit={flow.submit} problem={state.problem ?? null}
            guide={t(guideKey, { site })} />
          <WaitHelp guide="" seconds={seconds} />
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {state.link && (manual
              ? <Button look="primary" opensOutside onClick={() => void flow.openAgain()} data-connect-open="">{t("connect.openInBrowser")}</Button>
              : state.opened
                ? <Button look="quiet" onClick={() => void flow.openAgain()}>{t("connect.openAgain")}</Button>
                : <Button opensOutside onClick={() => void flow.openAgain()} data-connect-open="">{t("connect.openSite", { site })}</Button>)}
            {state.link && <CopyLinkButton link={state.link} prominent={manual} />}
            {cancel}
          </div>
          <OtherWay seconds={seconds} onTrouble={onTrouble} />
        </>;
      } else {
        const shut = !state.code && !state.opened && Boolean(state.link);
        body = <CodeStep code={state.code} site={site} link={state.link} onOpen={state.link ? () => void flow.openAgain() : null} cancel={cancel} opened={!shut}
          guide={state.code ? "" : t(shut ? "connect.guide.browserNotOpened" : "connect.guide.browser", { site })} seconds={seconds} onTrouble={onTrouble} />;
      }
      break;
    case "failed": {
      const installing = state.at === "installing";
      const plain = state.reason === "timeout" ? t(`connect.timeout.${state.at}`, { name })
        : state.reason === "lost" ? t("connect.lost")
          : installing ? (state.installReason && state.installReason !== "other" ? installFailedText(state.installReason, name) : t("connect.installFailed", { name }))
            : state.message ?? (state.reason === "unavailable" ? t("connect.unavailable", { name }) : t("connect.failed", { name }));
      body = <>
        <p role="alert" className="m-0 max-w-[400px] text-center text-[13px] leading-[18px] text-danger">{plain}</p>
        <div className="flex items-center gap-1.5">
          <Button onClick={flow.retry}>{t("common.tryAgain")}</Button>
          {state.at === "waiting" && state.link && <Button look="quiet" onClick={() => void flow.openAgain()} data-connect-reopen="">{t("connect.openAgain")}</Button>}
        </div>
        {onTrouble && !installing && <Button look="quiet" onClick={onTrouble} data-connect-trouble="">{t("connect.trouble")}</Button>}
      </>;
      break;
    }
  }
  const stageKey = state.stage === "waiting" ? `waiting-${state.kind}` : state.stage;
  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stageKey.startsWith("waiting") || stageKey === "failed") revealIfCovered(stageRef.current);
  }, [stageKey]);
  return (
    <StageSwap stage={stageKey} className="w-full">
      <div ref={stageRef} data-connect-stage={state.stage} className="flex w-full flex-col items-center gap-2.5">{body}</div>
    </StageSwap>
  );
}

export function revealIfCovered(element: HTMLElement | null): void {
  if (!element) return;
  const box = element.getBoundingClientRect();
  const bottom = box.bottom - 4;
  const hit = bottom > 0 && bottom < window.innerHeight ? document.elementFromPoint(box.left + box.width / 2, bottom) : null;
  if (hit && element.contains(hit)) return;
  element.scrollIntoView?.({ block: "center" });
}
