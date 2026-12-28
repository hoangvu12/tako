import { Fragment, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";

import type { Message } from "@/state/store";
import { ApiError } from "@/state/api";
import { t } from "@/lib/i18n";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import type { LocaleKey } from "@/locales";
import { AUTHORIZATION_LINK_MS, reserveConnectionPage, reusableConnectionUrl, type PendingAuthorization } from "@/lib/connector-oauth";
import { cancelAppSignIn, clearSettledSignIn, startAppSignIn, reopenAppSignIn, useAppSignIn, useNotAllowedApps, type AppSignInFlow, type AppSignInRequest } from "@/lib/app-sign-in";
import { useAppListings } from "@/state/server-data/app-catalog";
import { useConnectedApps } from "@/state/server-data/connected-apps";
import { useConnectorCardSends } from "@/state/server-data/connector-card";
import { ConnectWay } from "@/components/organisms/connect-apps/AppConnect";
import { listingIcon } from "@/components/organisms/connect-apps/native-entries";
import { signInTogether } from "@/components/organisms/connect-apps/sign-in-together";
import { connectsInOneClick, connectsOnlyOnComputer, refusalOf, signInWay } from "@/components/organisms/connect-apps/use-app-connections";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { cn } from "@/lib/cn";
import { ASK_CARD_LIFT, ASK_CARD_RING } from "./AskCard";
import { CardHint } from "./CardHint";
import { EventRow } from "@/components/organisms/chat/EventRow";
import { ServiceTile, type TileArt } from "@/components/atoms/icons/ServiceIcon";
import { Button } from "@/components/atoms/Button";
import { TileStack } from "@/components/molecules/TileStack";
import { HOME, MCP_SERVERS_ID, openConnectApps } from "@/components/organisms/connect-apps/open";
import { Icon } from "@/components/atoms/icons/Icon";
import { LoaderCircle } from "@/icons";
import { ConnectorCardWindow, SignInTogetherWindow } from "./ConnectorCardWindow";
import { friendlyError } from "@/lib/plain-error";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";

const SHOWN_IN_LINE = 4;
const STATUS_CHECK_MS = 4_000;
const STATUS_WATCH_MS = AUTHORIZATION_LINK_MS + 2 * 60 * 1_000;

export function ConnectorCard({ botId, threadId, message }: { botId: string; threadId: string; message: Message }) {
  const connector = message.connector!;
  const elsewhere = useOtherDevice();
  const answerFailed = useAnswerFailed();
  const gone = connector.dismissed || connector.superseded;
  const isMcp = connector.source === "mcp";
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | { key: LocaleKey } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [asking, setAsking] = useState<Omit<AppSignInRequest, "app"> | null>(null);
  const [authorization, setAuthorization] = useState<(PendingAuthorization & { target: string }) | null>(null);
  const polling = useRef(false);
  const opening = useRef<ReturnType<typeof reserveConnectionPage> | null>(null);

  const sends = useConnectorCardSends(botId, threadId, message.id);
  const target = JSON.stringify([botId, threadId, message.id]);
  const currentTarget = useRef(target);
  currentTarget.current = target;
  const pendingAuthorization = authorization?.target === target && connector.status !== "failed" && connector.status !== "connected" && !gone
    ? authorization : null;
  const authorizationUrl = reusableConnectionUrl(pendingAuthorization);
  useEffect(() => {
    setBusy(false);
    setLocalError(null);
    setRefusal(null);
    setAuthorization(null);
    setFilling(false);
    setAsking(null);
    return () => {
      opening.current?.cancel();
      opening.current = null;
    };
  }, [target, gone]);
  const listings = useAppListings(!isMcp).value;
  const listing = isMcp ? undefined : listings?.find((one) => one.id === connector.slug);
  const onComputer = listing !== undefined && connectsOnlyOnComputer(listing);
  const waiting = connector.status === "authorizing" || (onComputer && connector.status !== "connected");

  useEffect(() => {
    if (!waiting || gone) return;
    polling.current = true;
    const startedAt = Date.now();
    const check = () => {
      if (!polling.current) return;
      void sends.isConnected()
        .then((connected) => {
          if (connected) polling.current = false;
        })
        .catch(() => {});
    };
    const timer = setInterval(() => {
      if (Date.now() - startedAt >= STATUS_WATCH_MS) clearInterval(timer);
      else check();
    }, STATUS_CHECK_MS);
    const onReturn = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      polling.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [sends, gone, waiting]);

  const device = elsewhere?.id ?? THIS_DEVICE;
  const signIn = useAppSignIn();
  const flow = !isMcp && signIn && signIn.request.app === connector.slug && (signIn.request.label ?? undefined) === (connector.alias ?? undefined) ? signIn : null;
  const everyNotAllowed = useNotAllowedApps();
  const notAllowed = flow?.step === "connected" ? everyNotAllowed : [];
  const { accounts, state } = useConnectedApps();
  const replaces = connector.account;
  const working = isMcp ? [] : accounts.filter((account) => account.app === connector.slug && !account.needsReconnect);
  const arrived = working.map((account) => account.id).join();
  useEffect(() => {
    if (!arrived || gone || connector.status === "connected") return;
    void sends.isConnected().catch(() => {});
    clearSettledSignIn();
  }, [arrived, sends, connector.status, gone]);

  if (gone) return null;

  const openApp = () => openConnectApps({ kind: "detail", id: isMcp ? MCP_SERVERS_ID : connector.slug, forBot: connector.status !== "connected" }, elsewhere ?? undefined);

  const notSent = (showInCard: () => void) => answerFailed({ botId, threadId, messageId: message.id }, showInCard);

  const signInInBrowser = async (request: Omit<AppSignInRequest, "app">) => {
    setAsking(null);
    setLocalError(null);
    if (!await startAppSignIn({ app: connector.slug, ...request }, device)) notSent(() => {});
  };
  const forCard = { ...(connector.alias ? { label: connector.alias } : {}), ...(replaces ? { replaces } : {}) };
  const together = listing && listings && signInTogether(listing, listings, accounts, replaces !== undefined, flow?.request.also);
  const notAllowedHere = listing ? refusalOf(listing, notAllowed) : null;

  const connectApp = () => {
    if (flow?.step === "waiting") { if (flow.askAddress) openApp(); else reopenAppSignIn(); return; }
    setLocalError(null);
    if (!listing) openApp();
    else if (!connectsInOneClick(listing)) setFilling(true);
    else if (notAllowedHere) void signInInBrowser(forCard);
    else if (!together && (connector.status === "failed" || flow?.step === "failed")) void signInInBrowser(forCard);
    else setAsking(forCard);
  };

  const connect = async () => {
    if (busy || opening.current) return;
    const launch = reserveConnectionPage();
    opening.current = launch;
    const isCurrent = () => opening.current === launch && currentTarget.current === target;
    setBusy(true);
    setLocalError(null);
    setRefusal(null);
    try {
      const reusableUrl = reusableConnectionUrl(pendingAuthorization);
      const createdAt = reusableUrl ? pendingAuthorization!.createdAt : Date.now();
      const answered = reusableUrl ?? await sends.authorize();
      if (!isCurrent()) return;
      const url = mcpSignInLink(answered);
      if (!url) throw new Error(t("connectors.invalidAuthorizationUrl"));
      setAuthorization({ target, url, createdAt });
      if (!await launch.open(url) && isCurrent()) {
        setLocalError({ key: "connectors.card.popupBlocked" });
      }
    } catch (error) {
      notSent(() => {
        if (!isCurrent()) return;
        if (isMcp && error instanceof ApiError && error.status === 409) setRefusal(friendlyError(error));
        else setLocalError(friendlyError(error));
      });
    } finally {
      launch.cancel();
      if (isCurrent()) {
        opening.current = null;
        setBusy(false);
      }
    }
  };

  const resume = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await sends.resume();
    } catch (error) {
      notSent(() => setLocalError(friendlyError(error)));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    opening.current?.cancel();
    opening.current = null;
    setBusy(false);
    setAuthorization(null);
    void sends.dismiss()
      .catch((error) => notSent(() => setLocalError(friendlyError(error))));
  };

  const connected = connector.status === "connected";
  const authorizing = connector.status === "authorizing" || flow?.step === "waiting" || flow?.step === "finishing";
  const failed = connector.status === "failed" || flow?.step === "failed" || notAllowedHere !== null;
  const error = localError ?? (flow?.popupBlocked ? { key: "connectors.card.popupBlocked" as const } : flow?.step === "failed" ? flow.problem : notAllowedHere) ?? connector.error
    ?? (failed ? t("connectors.card.didNotFinish", { name: connector.label }) : undefined);
  const stopped = connector.stopped === true;

  const icon = listingIcon({ id: connector.slug, label: connector.label, logo: listing?.logo });
  const tile = <ServiceTile size={44} card={{ label: connector.label, ...icon }} />;
  const errorLine = error && <p role="alert" className="m-0 px-4 pb-4 text-[13px] leading-[18px] text-danger">{typeof error === "string" ? error : t(error.key)}</p>;
  const waitingLine = authorizing && (
    <p role="status" className="m-0 flex items-center gap-2 px-4 pb-4 text-[14px] leading-5 tracking-[0.01em] text-ink/[0.68]">
      <LoaderCircle size={16} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />
      {t("connectors.card.waitingFor", { name: connector.label })}
    </p>
  );

  if (stopped && !connected) {
    return (
      <ConnectorFrame state="settled" label={connector.label} tile={tile} description={t("chat.turnStopped")} />
    );
  }

  const company = listing?.signInCompany?.name;
  const alongside = company && connector.together?.apps.length ? connector.together.apps : null;
  const leftOut = connector.together?.notAllowed ?? [];
  const artOf = (id: string): TileArt => {
    const { label, logo } = listings?.find((one) => one.id === id) ?? { label: id };
    return { label, ...listingIcon({ id, label, logo }) };
  };
  const openConnected = () => alongside ? openConnectApps(HOME, elsewhere ?? undefined) : openApp();
  const goesOn = connector.resumed || stopped;
  const tryLeftOutAgain = (id: string) => {
    const app = listings?.find((one) => one.id === id);
    if (!app || !connectsInOneClick(app)) return openConnectApps({ kind: "detail", id }, elsewhere ?? undefined);
    const ranOut = accounts.find((account) => account.app === id && account.needsReconnect);
    void startAppSignIn({ app: id, ...(ranOut ? { replaces: ranOut.id } : {}) }, device);
  };

  if (connected && goesOn && !leftOut.length) {
    const name = alongside && company ? t("connectors.card.companyApps", { count: alongside.length + 1, company }) : connector.label;
    return (
      <EventRow botId="" data-connected-app={connector.slug} onPress={openConnected}
        line={{ icon: alongside ? { kind: "apps", art: [connector.slug, ...alongside].slice(0, SHOWN_IN_LINE).map(artOf) } : { kind: "app", art: { label: connector.label, ...icon } }, words: t("chat.line.appConnected", { name }), ring: false, arrow: true, tone: "quiet" }} />
    );
  }

  if (connected) {
    const count = working.length;
    const connectedLine = count
      ? t("connectors.card.connectedCount", { accounts: t(count === 1 ? "connectApps.accountCount.one" : "connectApps.accountCount.many", { count }) })
      : connector.connectedAs && connector.connectedAs !== connector.label ? t("connectors.card.connectedAs", { account: connector.connectedAs }) : t("connectors.card.connected");
    return (
      <ConnectorFrame
        state="settled"
        label={connector.label}
        name={alongside && company ? t("connectors.card.companyAppsConnected", { count: alongside.length + 1, company }) : undefined}
        tile={alongside ? <TileStack size={36} under="var(--chat-card)" tiles={[connector.slug, ...alongside].map(artOf)} /> : tile}
        title={count === 1 && connector.connectedAs && connector.connectedAs !== connector.label ? t("connectors.card.connectedAs", { account: connector.connectedAs }) : t("connectors.card.paused")}
        description={alongside && connector.connectedAs && connector.connectedAs !== connector.label ? connector.connectedAs : connectedLine}
        note={isMcp ? undefined : t("connectors.card.disconnectAnytime")}
        actions={<>
          {!goesOn && <button type="button" onClick={() => void resume()} disabled={busy} className={CONNECTOR_SECONDARY}>{t("connectors.card.continueTask")}</button>}
          <button type="button" onClick={openConnected} className={CONNECTOR_SECONDARY}>{t("connectApps.manageApp")}</button>
        </>}
      >
        {company && leftOut.map((id) => <LeftOutApp key={id} art={artOf(id)} company={company} flow={signIn?.request.app === id ? signIn : null} onTryAgain={() => tryLeftOutAgain(id)} />)}
        {waitingLine}
        {errorLine}
      </ConnectorFrame>
    );
  }

  const oneClick = listing !== undefined && connectsInOneClick(listing);
  const form = listing && filling && !authorizing ? listing : null;
  return (
    <ConnectorFrame
      state="pending"
      label={connector.label}
      tile={tile}
      name={isMcp ? t("connectors.card.signInTo", { label: connector.label }) : connector.reason && connector.alias ? `${connector.label} · ${connector.alias}` : connector.label}
      description={connector.reason ?? connector.alias ?? connector.description}
      note={onComputer ? undefined : isMcp ? t("connectors.card.mcpSignInHint") : listing && !oneClick ? t("connectors.card.fieldsHint", { name: connector.label }) : t("connectors.card.disconnectAnytime")}
      actions={<>
        {!onComputer && !form && <button
          type="button"
          onClick={() => { if (isMcp) void connect(); else connectApp(); }}
          disabled={busy || flow?.step === "opening" || flow?.step === "finishing"}
          className={authorizing ? CONNECTOR_SECONDARY : CONNECTOR_PRIMARY}
        >
          {authorizing
            ? t("connectors.card.reopen")
            : failed
              ? t("connectors.card.tryAgain")
              : t(isMcp ? "connectors.card.signIn" : "connectors.card.connect")}
        </button>}
        {isMcp && <button type="button" onClick={dismiss} aria-label={t("connectors.card.notNow")} title={t("connectors.card.notNow")} className={CONNECTOR_DISMISS}>
          <Icon name="close" size={14} />
        </button>}
      </>}
    >
      <AnimatePresence>{asking && (together
        ? <SignInTogetherWindow key="connect" together={together} onContinue={(also) => void signInInBrowser({ ...asking, also })} onClose={() => setAsking(null)} />
        : <ConnectorCardWindow key="connect" app={{ label: connector.label, ...icon }} onContinue={() => void signInInBrowser(asking)} onClose={() => setAsking(null)} />)}</AnimatePresence>
      {!form && waitingLine}
      {(isMcp || oneClick) && <div className="px-4 pb-3 empty:hidden"><CardHint id="spot.connector" /></div>}
      {form && (
        <div className="ca-embed">
          <ConnectWay listing={form} way={signInWay(form) ? "sign-in" : "key"} target={{ label: connector.alias, replaces: replaces ? { id: replaces } : undefined }}
            connections={{ state, flow, notAllowed, signIn: (request) => { if (together) setAsking(request); else void startAppSignIn(request, device); }, cancel: cancelAppSignIn }} onDone={() => setFilling(false)} />
        </div>
      )}
      {onComputer && <p className="px-4 pb-3 text-[13px] leading-[18px] text-ink/[0.68]">{t("connectApps.key.onComputer", { name: connector.label })}</p>}
      {refusal && <p role="status" className="px-4 pb-3 text-[13px] leading-[18px] text-ink/[0.68]">{refusal}</p>}
      {!form && errorLine}
      {flow?.askAddress && (
        <button type="button" onClick={openApp} className="mx-4 mb-3 self-start text-[12px] leading-4 tracking-[0.015em] text-ink/[0.68] underline">{t("connectApps.address.open")}</button>
      )}
      {authorizationUrl && (
        <a href={authorizationUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => {
          if (!reusableConnectionUrl(pendingAuthorization)) {
            event.preventDefault();
            void connect();
          }
        }} className="mx-4 mb-3 inline-block self-start text-[12px] leading-4 tracking-[0.015em] text-ink/[0.68] underline">
          {t("connectors.openAuthorizationPage")}
        </a>
      )}
    </ConnectorFrame>
  );
}

const CONNECTOR_BUTTON = "inline-flex h-8 shrink-0 items-center justify-center rounded-full px-3 text-[14px] font-medium leading-5 tracking-[0.01em] transition-colors duration-[120ms] ease-out focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:cursor-default disabled:bg-ink/15 disabled:text-ink/30";
const CONNECTOR_PRIMARY = cn(CONNECTOR_BUTTON, "bg-ink text-app hover:bg-[color-mix(in_srgb,var(--color-ink)_88.5%,var(--color-composer))]");
const CONNECTOR_SECONDARY = cn(CONNECTOR_BUTTON, "bg-ink/[0.06] text-ink hover:bg-ink/10");
const CONNECTOR_DISMISS = "-me-1 flex size-7 shrink-0 items-center justify-center rounded-full text-ink/[0.56] transition-colors duration-[120ms] ease-out hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus pointer-coarse:size-9";

function LeftOutApp({ art, company, flow, onTryAgain }: { art: TileArt; company: string; flow: AppSignInFlow | null; onTryAgain: () => void }) {
  const waiting = flow?.step === "waiting" || flow?.step === "opening" || flow?.step === "finishing";
  const said = waiting ? t("connectors.card.waitingFor", { name: art.label }) : flow?.step === "failed" && flow.problem ? flow.problem : t("connectors.card.notAllowed", { company });
  return (
    <div data-left-out="" className="mx-4 flex items-center gap-2.5 border-t border-edge pb-3.5 pt-3">
      <ServiceTile size={32} card={art} />
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate text-[13px] font-medium leading-[18px] text-ink">{art.label}</p>
        <p role="status" className={cn("m-0 text-[12px] leading-4 [overflow-wrap:anywhere]", waiting ? "text-ink/[0.68]" : "text-warning")}>{said}</p>
      </div>
      <Button size="row" disabled={flow?.step === "opening" || flow?.step === "finishing"} onClick={waiting ? reopenAppSignIn : onTryAgain}>{t(waiting ? "connectors.card.reopen" : "connectors.card.tryAgain")}</Button>
    </div>
  );
}

const breakingAfterAt = (text: string) => text.split("@").map((part, at) => at ? <Fragment key={at}>@<wbr />{part}</Fragment> : part);

function ConnectorFrame({ state, label, tile, name, title, description, actions, note, children }: {
  state: "pending" | "settled";
  label: string;
  tile: React.ReactNode;
  name?: string;
  title?: string;
  description: string;
  actions?: React.ReactNode;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={label} data-tour={state === "pending" ? "connector" : undefined} data-ask-card={state} className="flex w-full max-w-[560px] flex-col gap-2 text-start">
      <section className={cn("flex flex-col rounded-[24px]", ASK_CARD_RING, ASK_CARD_LIFT)}>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          {tile}
          <div className="min-w-0 grow basis-28 py-0.5" title={title}>
            <p className={cn("m-0 text-[14px] font-medium leading-5 tracking-[0.01em] text-ink", state === "settled" ? "line-clamp-2" : "truncate")}><bdi dir="auto">{name ?? label}</bdi></p>
            <div className="text-[14px] [overflow-wrap:anywhere] leading-5 tracking-[0.01em] text-ink/[0.68]">{breakingAfterAt(description)}</div>
          </div>
          {actions && <div className="ms-auto flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
        {children}
      </section>
      {note && <p className="m-0 px-4 text-[12px] leading-4 tracking-[0.01em] text-ink/[0.56]">{note}</p>}
    </div>
  );
}
