import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/atoms/Button";
import { Globe } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { useLocalBrowser } from "@/state/server-data/local-browser";
import { useStore, type Bot } from "@/state/store";
import { LocalBrowserLive, type MorphFrom } from "./LocalBrowserLive";

function LocalBrowserClosed({ bot, wide = false, pill, onStart }: {
  bot: Bot; wide?: boolean; pill: RefObject<HTMLButtonElement | null>; onStart: () => void;
}) {
  return (
    <section data-local-browser="closed" aria-label={t("localBrowser.label", { name: bot.name })} className={cn("flex transition-opacity duration-200 ease-out starting:opacity-0", wide && "m-auto", phoneApp() && "flex-col items-center gap-4 px-6 pb-6 pt-10 text-center")}>
      {phoneApp() && <p className="max-w-[300px] text-lead text-ink-secondary">{t("localBrowser.explain", { name: bot.name })}</p>}
      <Button ref={pill} size="card" icon={<Globe />} data-local-browser-action="start" onClick={onStart}>{t("localBrowser.start")}</Button>
    </section>
  );
}

type Override = { kind: "started"; from: MorphFrom | null; startPage: boolean } | { kind: "closed"; confirmed: boolean };

export function LocalBrowserSection({ bot, wide = false, onBrowserClosed, onlyWhileOpen = false }: {
  bot: Bot; onlyWhileOpen?: boolean;
  wide?: boolean;
  onBrowserClosed?: () => void;
}) {
  const { state, dispatch } = useStore();
  const { open, unreachable, known } = useLocalBrowser(bot.id, bot.threadId, bot.browser !== false);
  const [override, setOverride] = useState<Override | null>(null);
  const [signIn, setSignIn] = useState<{ url: string; site: string; nonce: number } | null>(null);
  const pill = useRef<HTMLButtonElement | null>(null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (known) return;
    const timer = setTimeout(() => setLate(true), 1_500);
    return () => clearTimeout(timer);
  }, [known]);
  useEffect(() => { setOverride(null); setSignIn(null); }, [bot.id, bot.threadId]);
  const consumedSignIn = useRef(0);
  const requestedSignIn = state.signInFocus?.botId === bot.id && !state.signInFocus.consumed && state.signInFocus.place === "browser" ? state.signInFocus : null;
  useEffect(() => {
    if (!requestedSignIn || consumedSignIn.current === requestedSignIn.requestId) return;
    consumedSignIn.current = requestedSignIn.requestId;
    setOverride({ kind: "started", from: null, startPage: false });
    setSignIn({ url: requestedSignIn.url, site: requestedSignIn.site, nonce: requestedSignIn.requestId });
    dispatch?.({ type: "signInFocusConsumed", requestId: requestedSignIn.requestId });
  }, [requestedSignIn, dispatch]);
  useEffect(() => {
    if (override?.kind === "started" && open) setOverride(null);
    if (override?.kind === "closed" && !override.confirmed && !open && known) setOverride({ ...override, confirmed: true });
  }, [override, open, known]);
  const unconfirmed = override?.kind === "closed" && !override.confirmed;
  useEffect(() => {
    if (!unconfirmed) return;
    const timer = setTimeout(() => setOverride((current) => (current?.kind === "closed" && !current.confirmed ? null : current)), 12_000);
    return () => clearTimeout(timer);
  }, [unconfirmed]);

  const live = override?.kind === "started" || Boolean(requestedSignIn) ? true : override?.kind === "closed" && !override.confirmed ? false : open;

  const start = () => {
    const box = pill.current?.getBoundingClientRect();
    setOverride({ kind: "started", from: box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null, startPage: true });
  };
  const ended = (kind: "closed" | "ended") => () => {
    setOverride({ kind: "closed", confirmed: kind === "ended" && !open });
    if (kind === "closed") onBrowserClosed?.();
  };

  const from = override?.kind === "started" ? override.from : null;
  if (onlyWhileOpen && !live) return null;
  return live ? <LocalBrowserLive key={`${bot.id}\n${bot.threadId ?? ""}`} bot={bot} wide={wide} from={from} started={override?.kind === "started" && override.startPage} signIn={signIn} onClosed={ended("closed")} onEnded={ended("ended")} />
    : unreachable && !override ? <p className={cn("py-4 text-center text-body text-ink-secondary", wide && "m-auto")}>{t("deviceScreen.noAnswer", { name: t("localBrowser.label", { name: bot.name }) })}</p>
    : known || late || override ? <LocalBrowserClosed bot={bot} wide={wide} pill={pill} onStart={start} /> : null;
}
