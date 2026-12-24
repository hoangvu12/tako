import { useEffect, useRef, useState, type ReactNode } from "react";

import { useComputerInUse } from "@/lib/computer-in-use";
import { canWatchScreens, showsItsScreen, useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { ComputerInUse } from "../../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../../packages/shared/device-link";
import { BotAvatar } from "../Avatar";
import { COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT } from "../bot-panel/ComputerScreenMascot";
import { LocalBrowserLive } from "../bot-panel/LocalBrowser";
import { DeviceScreenView } from "./DeviceScreenView";
import { deviceScreen } from "./screen-stream";

const IN_HAND_MS = 3_000;
const LOOK_AGAIN_MS = 500;
const RECONNECT_MS = 3_000;

const controlsScreen = (using: ComputerInUse | null | undefined) =>
  using?.watch === "screen" && deviceScreen(using.deviceId).read().control !== "no";

/** What a bot does on one of the person's computers, in place of `children` while it works there. The view follows the
 * work, but never changes while the person types or clicks in it. */
export function BotOnDevice({ bot, wide = false, children }: { bot: Bot; wide?: boolean; children: ReactNode }) {
  return <Followed key={`${bot.id}\n${bot.threadId}`} bot={bot} wide={wide}>{children}</Followed>;
}

function Followed({ bot, wide, children }: { bot: Bot; wide: boolean; children: ReactNode }) {
  const using = useComputerInUse(bot);
  const [shown, setShown] = useState(using);
  const usedAt = useRef(-Infinity);
  const use = () => { usedAt.current = performance.now(); };
  useEffect(() => {
    if (using === undefined || using === shown) return;
    const follow = () => { if (performance.now() - usedAt.current >= IN_HAND_MS && !controlsScreen(shown)) setShown(using); };
    follow();
    const timer = setInterval(follow, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [using, shown]);

  if (shown === undefined) return null;
  return (
    <div className="contents" onKeyDownCapture={use} onPointerDownCapture={use} onWheelCapture={use}>
      {shown ? (
        <div data-bot-on-device={shown.watch} className="flex min-w-0 flex-1 flex-col">
          {shown.watch === "tab" ? <OwnTab bot={bot} wide={wide} /> : <Screen bot={bot} using={shown} />}
          <p className="m-0 flex min-h-6 shrink-0 items-center justify-center px-3 py-2 text-pretty text-center text-[12px] leading-4 text-ink/[0.56]">
            {t("computer.botUsing", { name: bot.name, computer: shown.name })}
          </p>
        </div>
      ) : children}
    </div>
  );
}

function OwnTab({ bot, wide }: { bot: Bot; wide: boolean }) {
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => setEnded(false), RECONNECT_MS);
    return () => clearTimeout(timer);
  }, [ended]);
  const end = () => setEnded(true);
  return (
    <div className={wide ? "px-3" : undefined}>
      {ended ? <Resting bot={bot}>{t("browser.panel.connecting")}</Resting> : <LocalBrowserLive bot={bot} wide={wide} onClosed={end} onEnded={end} />}
    </div>
  );
}

function Screen({ bot, using }: { bot: Bot; using: ComputerInUse }) {
  const devices = useDevices()?.devices;
  if (!devices) return null;
  const device = devices.find(({ id }) => id === using.deviceId);
  if (device && canWatchScreens() && showsItsScreen(device)) return <Watched device={device} />;
  return (
    <div className="px-3">
      <Resting bot={bot}>{t(device?.self ? "computer.watch.here" : !device || showsItsScreen(device) ? "computer.watch.inApp" : "computer.watch.notYet")}</Resting>
    </div>
  );
}

function Watched({ device }: { device: WireDevice }) {
  useEffect(() => {
    const screen = deviceScreen(device.id);
    if (!screen.read().watching) screen.watch();
  }, [device.id]);
  return <DeviceScreenView device={device} stops={false} />;
}

const Resting = ({ bot, children }: { bot: Bot; children: ReactNode }) => (
  <div className={COMPUTER_FRAME_CLASS} style={{ aspectRatio: String(COMPUTER_SCREEN_ASPECT) }}>
    <BotAvatar bot={bot} size={32} animated={false} />
    <span className="max-w-[80%] text-pretty text-ink-secondary">{children}</span>
  </div>
);
