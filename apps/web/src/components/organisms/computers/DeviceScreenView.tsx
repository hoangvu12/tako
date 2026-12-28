import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { cn } from "@/lib/cn";
import { screenSurface } from "@/lib/bot-pointer";
import { t } from "@/lib/i18n";
import { usePageVisible } from "@/lib/page-visible";
import type { Bot } from "@/state/store";
import { Keyboard, Play } from "@/icons";
import { BotPointer } from "./BotPointer";
import { SidebarPopoverMenu } from "@/components/molecules/SidebarPopoverMenu";
import { mdPrimaryCls, rowButtonCls } from "@/components/molecules/GrokDialog";
import { SegmentedTabs } from "@/components/atoms/SegmentedTabs";
import { ALT, sendInput, TAB, WINDOWS } from "./remote-input";
import { deviceScreen, type DeviceScreenState } from "./screen-stream";

const iconButtonCls = "flex size-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink/6 text-ink outline-none hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

const ENDED = {
  "stopped-there": "deviceScreen.ended.stoppedThere",
  locked: "deviceScreen.ended.locked",
  asleep: "deviceScreen.ended.asleep",
  display: "deviceScreen.ended.display",
  replaced: "deviceScreen.ended.replaced",
  off: "deviceScreen.ended.off",
  lost: "deviceScreen.ended.lost",
  path: "deviceScreen.ended.path",
  failed: "deviceScreen.ended.failed",
  "app-closed": "deviceScreen.ended.appClosed",
} as const;
const CLOSED = {
  locked: "deviceScreen.locked",
  off: "deviceScreen.off",
  older: "deviceScreen.older",
  "app-closed": "deviceScreen.appClosed",
  "no-answer": "deviceScreen.noAnswer",
} as const;

export const PICTURE_LINE = "m-0 min-w-0 text-pretty px-1 text-[13px] leading-[18px] text-ink-secondary";

type WatchedDevice = Pick<WireDevice, "id" | "name" | "online" | "unreachablePort">;

function statusOf(state: DeviceScreenState, name: string, pictureShows: boolean, bot?: string): string {
  if (!pictureShows) return bot ? t("computer.botUsing", { name: bot, computer: name }) : t("deviceScreen.starting");
  if (state.control === "yes") return t("deviceScreen.controlling", { name });
  if (state.controlLost === "person") return t("deviceScreen.personThere", { name });
  if (state.controlLost === "failed") return t("deviceScreen.controlFailed");
  return bot ? t("computer.botUsingClick", { name: bot, computer: name }) : t("deviceScreen.clickToControl");
}

function whyAtRest(state: DeviceScreenState, { name, online, unreachablePort }: WatchedDevice): { closed: string | null; ended: string | null } {
  if (!online) return { closed: t(unreachablePort === undefined ? "deviceScreen.offline" : "deviceScreen.appClosed", { name }), ended: null };
  if (state.access !== "ready" && state.access !== "opening") return { closed: t(CLOSED[state.access], { name }), ended: null };
  return { closed: null, ended: state.ended ? t(ENDED[state.ended], { name }) : null };
}

export function DeviceScreenView({ device, bots, botAtWork }: { device: WatchedDevice; bots: readonly Pick<Bot, "id" | "color">[]; botAtWork?: { name: string } }) {
  const screen = useMemo(() => deviceScreen(device.id), [device.id]);
  const state = useSyncExternalStore(screen.subscribe, screen.read, screen.read);
  const visible = usePageVisible();
  const live = state.watching;
  const [playing, setPlaying] = useState<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const typing = useRef<HTMLTextAreaElement>(null);
  const picture = useRef<HTMLDivElement>(null);

  const shown = visible && (device.online || live);
  useEffect(() => (shown ? screen.retain() : undefined), [screen, shown]);
  useEffect(() => { if (video.current) video.current.srcObject = state.stream; }, [state.stream]);

  const controlling = state.control === "yes";
  useEffect(() => {
    if (state.control === "no") return;
    const giveBack = () => screen.control(false);
    const outside = (event: Event) => {
      if (!(event.target as Element).closest("[data-device-screen-picture], [data-device-screen-bar] button, [role=menu]")) giveBack();
    };
    window.addEventListener("blur", giveBack);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      window.removeEventListener("blur", giveBack);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [screen, state.control]);
  useEffect(() => () => screen.control(false), [screen]);
  useEffect(() => {
    if (!controlling) return;
    window.takoDesktop?.holdKeys?.(true);
    const stop = sendInput({ picture: video.current!, typingField: typing.current!, send: screen.act });
    return () => {
      stop();
      window.takoDesktop?.holdKeys?.(false);
    };
  }, [screen, controlling]);

  const sendKeys = (...keys: number[]) => {
    for (const key of keys) screen.act({ key, down: true });
    for (const key of keys.toReversed()) screen.act({ key, down: false });
  };

  const chosen = state.displays.find((one) => one.id === state.display);
  const ratio = chosen ? chosen.width / chosen.height : 16 / 9;
  const still = (device.online || live) && state.display ? state.stills[state.display] : undefined;
  const pictureShows = live && playing !== null && playing === state.stream;
  const refusal = pictureShows && state.refused ? t(state.refused === "admin" ? "deviceScreen.refused.admin" : "deviceScreen.refused.prompt", { name: device.name }) : null;
  const atRest = whyAtRest(state, device);
  const status = statusOf(state, device.name, pictureShows, botAtWork?.name);
  const bar = (
    <div data-device-screen-bar="" className="flex min-h-9 items-center justify-center gap-1.5">
      <p className={cn(PICTURE_LINE, botAtWork ? "text-center" : "flex-1")}>{status}</p>
      {controlling && (
        <>
          <SidebarPopoverMenu align="end" triggerClassName={iconButtonCls} ariaLabel={t("deviceScreen.sendKeys")} triggerTitle={t("deviceScreen.sendKeys")}
            onOpenChange={(open) => { if (!open) typing.current?.focus({ preventScroll: true }); }}
            items={[
              { key: "alt-tab", label: t("deviceScreen.altTab"), onSelect: () => sendKeys(ALT, TAB) },
              { key: "windows", label: t("deviceScreen.windowsKey"), onSelect: () => sendKeys(WINDOWS) },
            ]}
            renderTrigger={() => <Keyboard size={16} aria-hidden="true" />} />
          <button type="button" onClick={() => screen.control(false)} className={rowButtonCls}>{t("deviceScreen.giveBack")}</button>
        </>
      )}
      {!botAtWork && <button type="button" onClick={screen.stop} className={rowButtonCls}>{t("deviceScreen.stop")}</button>}
    </div>
  );

  return (
    <section aria-label={t("deviceScreen.label", { name: device.name })} data-device-screen={device.id}
      className="flex min-w-0 flex-1 flex-col gap-2 px-3 pb-3 text-ink">
      <p role="status" className="sr-only">{live ? refusal ?? status : atRest.closed ?? atRest.ended}</p>
      {live && !botAtWork && bar}
      <div className={cn("flex min-h-0 flex-1 items-center [container-type:size]", botAtWork ? "flex-col gap-1.5" : "justify-center")}>
        <div ref={picture} data-device-screen-picture="" className={cn("relative overflow-hidden rounded-xl bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_6%)]", still && "bg-black")}
          style={{ aspectRatio: String(ratio), width: `min(100cqw, ${botAtWork ? "(100cqh - 3rem)" : "100cqh"} * ${ratio})` }}>
          {still && !pictureShows && <img src={still} alt="" className="absolute inset-0 size-full scale-110 object-cover blur-xl brightness-[.45]" />}
          {live && (
            <video ref={video} muted autoPlay playsInline disablePictureInPicture aria-label={t("deviceScreen.picture", { name: device.name })}
              onLoadedData={() => setPlaying(state.stream)}
              onPointerDown={() => { if (state.control === "no" && pictureShows) screen.control(true); }}
              className={cn("absolute inset-0 size-full object-contain", controlling ? "cursor-none touch-none" : "cursor-pointer", !pictureShows && "opacity-0")} />
          )}
          {pictureShows && chosen && !controlling && bots.map(({ id, color }) => <BotPointer key={id} host={picture} botId={id} color={color} surface={screenSurface(device.id, chosen.id)} surfaceWidth={chosen.width} />)}
          {refusal && <p className="pointer-events-none absolute inset-x-0 bottom-0 m-0 text-pretty bg-black/80 px-3 py-2 text-center text-[13px] leading-[18px] text-white">{refusal}</p>}
          {live && !pictureShows && <Over onImage={Boolean(still)}><Spinner /></Over>}
          {!live && <AtRest name={device.name} {...atRest} ready={state.access === "ready"} onWatch={screen.watch} onImage={Boolean(still)} />}
          <textarea ref={typing} aria-label={t("deviceScreen.typing", { name: device.name })} tabIndex={-1} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            className="pointer-events-none absolute bottom-0 left-0 size-px resize-none opacity-0" />
        </div>
        {botAtWork && bar}
      </div>
      {state.displays.length > 1 && state.access === "ready" && (
        <SegmentedTabs label={t("deviceScreen.screens")} className="self-center" value={state.display ?? ""} onChange={(display) => screen.choose(display)}
          tabs={state.displays.map((display, index) => ({ value: display.id, label: t("deviceScreen.screenNumber", { number: index + 1 }) }))} />
      )}
    </section>
  );
}

const Over = ({ children, onImage }: { children: ReactNode; onImage: boolean }) => (
  <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center", onImage && "text-white")}>{children}</div>
);

const Spinner = () => <span aria-hidden="true" className="size-6 animate-spin rounded-full border-2 border-current/20 border-t-current motion-reduce:animate-none" />;

function AtRest({ name, closed, ended, ready, onWatch, onImage }: { name: string; closed: string | null; ended: string | null; ready: boolean; onWatch: () => void; onImage: boolean }) {
  return (
    <Over onImage={onImage}>
      <span className="max-w-full truncate text-[15px] font-medium leading-[22px]">{name}</span>
      {closed ? <p className="m-0 max-w-[36ch] text-pretty text-[13px] leading-[18px]">{closed}</p> : (
        <>
          <button type="button" disabled={!ready} onClick={onWatch} className={cn(mdPrimaryCls, "gap-2", onImage && "bg-white text-black enabled:hover:bg-white/90")}>
            <Play size={14} fill="currentColor" aria-hidden="true" />{t("deviceScreen.watch")}
          </button>
          {ended && <p className="m-0 max-w-[36ch] text-pretty text-[13px] leading-[18px]">{ended}</p>}
        </>
      )}
    </Over>
  );
}
