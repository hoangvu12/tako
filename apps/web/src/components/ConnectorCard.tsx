import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import { api, type Bot, type Message } from "@/state/store";
import { ApiError } from "@/state/api";
import { t } from "@/lib/i18n";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import type { LocaleKey } from "@/locales";
import { AUTHORIZATION_LINK_MS, reserveConnectionPage, reusableConnectionUrl, type PendingAuthorization } from "@/lib/connector-oauth";
import { cancelAppSignIn, clearSettledSignIn, startAppSignIn, reopenAppSignIn, useAppSignIn } from "@/lib/app-sign-in";
import { useConnectedApps } from "@/lib/connected-apps";
import { appListingsNow, loadAppListings } from "@/lib/app-listings";
import { REPLACED_BY_EMAIL } from "../../../../packages/shared/connected-apps";
import { ConnectWay } from "./connect-apps/AppConnect";
import { listingIcon } from "./connect-apps/native-entries";
import { connectsInOneClick, connectsOnlyOnComputer, signInWay } from "./connect-apps/use-app-connections";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { cn } from "@/lib/cn";
import { ASK_CARD_LIFT, ASK_CARD_RING } from "./AskCard";
import { CardHint } from "./CardHint";
import { ServiceTile } from "./ServiceIcon";
import { openConnectApps } from "./connect-apps/open";
import { EMAIL_SLUG } from "../../../../packages/shared/email";
import { Icon } from "./Icon";
import { friendlyError } from "@/lib/plain-error";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";

const STATUS_CHECK_MS = 4_000;
const STATUS_WATCH_MS = AUTHORIZATION_LINK_MS + 2 * 60 * 1_000;

export function ConnectorCard({ botId, threadId, message }: { botId: string; color?: Bot["color"]; threadId: string; message: Message }) {
  const connector = message.connector!;
  const elsewhere = useOtherDevice();
  const answerFailed = useAnswerFailed();
  const gone = connector.dismissed || connector.superseded;
  const isMcp = connector.source === "mcp";
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | { key: LocaleKey } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [authorization, setAuthorization] = useState<(PendingAuthorization & { target: string }) | null>(null);
  const polling = useRef(false);
  const opening = useRef<ReturnType<typeof reserveConnectionPage> | null>(null);

  const endpoint = `/api/bots/${encodeURIComponent(botId)}/connector-cards/${encodeURIComponent(message.id)}`;
  const target = `${endpoint}?threadId=${encodeURIComponent(threadId)}`;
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
    return () => {
      opening.current?.cancel();
      opening.current = null;
    };
  }, [target, gone]);
  const checkStatus = useCallback(async () => {
    const result = await api(`${endpoint}/status?threadId=${encodeURIComponent(threadId)}`);
    return Boolean(result.connected);
  }, [endpoint, threadId]);

  const [listings, setListings] = useState(appListingsNow);
  useEffect(() => { if (!isMcp) loadAppListings().then(setListings, () => {}); }, [isMcp]);
  const listing = isMcp ? undefined : listings?.find((one) => one.id === connector.slug);
  const notOffered = !isMcp && listings !== null && !listing;
  const onComputer = listing !== undefined && connectsOnlyOnComputer(listing);
  const waiting = connector.status === "authorizing" || (onComputer && connector.status !== "connected");

  useEffect(() => {
    if (!waiting || gone) return;
    polling.current = true;
    const startedAt = Date.now();
    const check = () => {
      if (!polling.current) return;
      void checkStatus()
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
  }, [checkStatus, gone, waiting]);

  const device = elsewhere?.id ?? THIS_DEVICE;
  const signIn = useAppSignIn();
  const flow = !isMcp && signIn && signIn.request.app === connector.slug && (signIn.request.label ?? undefined) === (connector.alias ?? undefined) ? signIn : null;
  const { accounts, state } = useConnectedApps();
  const replaces = connector.account;
  const arrived = isMcp ? "" : accounts.filter((account) => account.app === connector.slug && !account.needsReconnect).map((account) => account.id).join();
  useEffect(() => {
    if (!arrived || gone || connector.status === "connected") return;
    void checkStatus().catch(() => {});
    clearSettledSignIn();
  }, [arrived, checkStatus, connector.status, gone]);

  if (gone) return null;

  const openApp = () => openConnectApps({ kind: "detail", id: connector.slug, forBot: connector.status !== "connected" }, elsewhere ?? undefined);

  const notSent = (showInCard: () => void) => answerFailed({ botId, threadId, messageId: message.id }, showInCard);

  const connectApp = async () => {
    if (flow?.step === "waiting") { if (flow.askAddress) openApp(); else reopenAppSignIn(); return; }
    setLocalError(null);
    if (!listing) { openApp(); return; }
    if (!connectsInOneClick(listing)) { setFilling(true); return; }
    const started = await startAppSignIn({ app: listing.id, ...(connector.alias ? { label: connector.alias } : {}), ...(replaces ? { replaces } : {}) }, device);
    if (!started) notSent(() => {});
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
      const result = reusableUrl ? { url: reusableUrl } : await api(`${endpoint}/authorize`, {
          method: "POST",
          body: JSON.stringify({ threadId }),
        });
      if (!isCurrent()) return;
      const url = mcpSignInLink(typeof result.url === "string" ? result.url : null);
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
      await api(`${endpoint}/resume`, { method: "POST", body: JSON.stringify({ threadId }) });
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
    void api(`${endpoint}/dismiss`, { method: "POST", body: JSON.stringify({ threadId }) })
      .catch((error) => notSent(() => setLocalError(friendlyError(error))));
  };

  const connected = connector.status === "connected";
  const authorizing = connector.status === "authorizing" || flow?.step === "waiting" || flow?.step === "finishing";
  const error = localError ?? (flow?.popupBlocked ? { key: "connectors.card.popupBlocked" as const } : flow?.step === "failed" ? flow.problem : undefined) ?? connector.error;
  const stopped = connector.stopped === true;

  const { logo, ...icon } = listingIcon({ id: connector.slug, label: connector.label });
  const tile = <ServiceTile size={44} card={{ label: connector.label, ...icon, logo: isMcp ? null : logo }} />;
  const errorLine = error && <p role="alert" className="px-4 pb-3 text-[13px] leading-[18px] text-danger">{typeof error === "string" ? error : t(error.key)}</p>;

  if (!isMcp && REPLACED_BY_EMAIL.has(connector.slug) && !connected) {
    return (
      <ConnectorFrame state="settled" label={connector.label} tile={tile} description={t("connectApps.replaced")}
        actions={<button type="button" onClick={() => openConnectApps({ kind: "detail", id: EMAIL_SLUG }, elsewhere ?? undefined)} className={CONNECTOR_SECONDARY}>{t("connectApps.replaced.open")}</button>} />
    );
  }

  if ((stopped || notOffered) && !connected) {
    return (
      <ConnectorFrame state="settled" label={connector.label} tile={tile} description={notOffered ? t("connectors.card.notOffered", { name: connector.label }) : t("chat.turnStopped")} />
    );
  }

  if (connected) {
    return (
      <ConnectorFrame
        state="settled"
        label={connector.label}
        tile={tile}
        title={connector.resumed ? t("connectors.card.resumed") : t("connectors.card.paused")}
        description={`${connector.connectedAs && connector.connectedAs !== connector.label ? t("connectors.card.connectedAs", { account: connector.connectedAs }) : t("connectors.card.connected")}${connector.resumed ? ` · ${t("connectors.card.continuing")}` : stopped ? ` · ${t("chat.turnStopped")}` : ""}`}
        actions={<>
          {!connector.resumed && !stopped && (
            <button type="button" onClick={() => void resume()} disabled={busy} className={CONNECTOR_SECONDARY}>{t("connectors.card.continueTask")}</button>
          )}
          <button type="button" onClick={openApp} className={CONNECTOR_SECONDARY}>{t("connectApps.manageApp")}</button>
        </>}
      >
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
      name={isMcp ? t("connectors.card.signInTo", { label: connector.label }) : connector.label}
      description={authorizing ? t("connectors.card.waiting") : connector.alias ?? connector.description}
      note={onComputer ? undefined : isMcp ? t("connectors.card.mcpSignInHint") : listing && t(oneClick ? "connectApps.signIn.about" : "connectors.card.fieldsHint", { name: connector.label })}
      actions={<>
        {!onComputer && !form && <button
          type="button"
          onClick={() => void (isMcp ? connect() : connectApp())}
          disabled={busy || flow?.step === "opening" || flow?.step === "finishing"}
          className={authorizing ? CONNECTOR_SECONDARY : CONNECTOR_PRIMARY}
        >
          {authorizing
            ? t("connectors.card.openAgain")
            : connector.status === "failed" || flow?.step === "failed"
              ? t("connectors.card.tryAgain")
              : t(isMcp ? "connectors.card.signIn" : "connectors.card.connect")}
        </button>}
        <button type="button" onClick={dismiss} aria-label={t("connectors.card.notNow")} title={t("connectors.card.notNow")} className={CONNECTOR_DISMISS}>
          <Icon name="close" size={14} />
        </button>
      </>}
    >
      {(isMcp || oneClick) && <div className="px-4 pb-3 empty:hidden"><CardHint id="spot.connector" /></div>}
      {form && (
        <div className="ca-embed">
          <ConnectWay listing={form} way={signInWay(form) ? "sign-in" : "key"} target={{ label: connector.alias, replaces: replaces ? { id: replaces } : undefined }}
            connections={{ state, flow, signIn: (request) => void startAppSignIn(request, device), cancel: cancelAppSignIn }} onDone={() => setFilling(false)} />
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
    <div role="group" aria-label={label} data-tour={state === "pending" ? "connector" : undefined} data-ask-card={state} className="w-full max-w-[560px] rounded-[24px] text-start">
      <section className={cn("flex flex-col rounded-[24px]", ASK_CARD_RING, ASK_CARD_LIFT)}>
        <div className="flex flex-wrap items-center gap-2.5 p-4">
          {tile}
          <div className="min-w-0 grow basis-28 py-0.5" title={title}>
            <p className="m-0 truncate text-[14px] font-medium leading-5 tracking-[0.01em] text-ink"><bdi dir="auto">{name ?? label}</bdi></p>
            <div className="text-[14px] [overflow-wrap:anywhere] leading-5 tracking-[0.01em] text-ink/[0.68]">{breakingAfterAt(description)}</div>
          </div>
          {actions && <div className="ms-auto flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
        {children}
        {note && <p className="m-0 px-4 pb-4 text-[12px] leading-4 tracking-[0.01em] text-ink/[0.56]">{note}</p>}
      </section>
    </div>
  );
}
