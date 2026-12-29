import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { listenLiveFrames } from "@/lib/live-events";
import { useComputerInUse } from "@/state/server-data/computer-in-use";
import { canWatchScreens, hasWatchableScreen } from "@/lib/devices";
import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { ComputerInUse } from "../../../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { BotAvatar } from "@/components/atoms/Avatar";
import { COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT } from "./ComputerScreenMascot";
import { BotLine } from "./browser-strip";
import { LocalBrowserLive } from "./LocalBrowserLive";
import { OwnComputer } from "./OwnComputer";
import { DeviceScreenView, PICTURE_LINE } from "./DeviceScreenView";
import { deviceScreen } from "./screen-stream";

const IN_HAND_MS = 3_000;
const LOOK_AGAIN_MS = 500;
const RECONNECT_MS = 3_000;

const controlsScreen = (using: ComputerInUse | null | undefined) =>
  using?.watch === "screen" && using.deviceId !== null && deviceScreen(using.deviceId).read().control !== "no";

const botUsing = (bot: Bot, { name }: ComputerInUse) => t("computer.botUsing", { name: bot.name, computer: name });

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
    const personIsUsingIt = () => performance.now() - usedAt.current < IN_HAND_MS || controlsScreen(shown);
    const follow = () => { if (!personIsUsingIt()) setShown(using); };
    follow();
    const timer = setInterval(follow, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [using, shown]);

  if (shown === undefined) return null;
  return (
    <div className="contents" onKeyDownCapture={use} onPointerDownCapture={use} onWheelCapture={use}>
      {!shown ? children : shown.watch === "tab" ? <OwnTab bot={bot} wide={wide} using={shown} /> : shown.deviceId === null ? <Named bot={bot} wide={wide} using={shown}><OwnComputer bot={bot} wakeOnOpen captioned={false} /></Named> : <Screen bot={bot} wide={wide} using={shown} />}
    </div>
  );
}

const Under = ({ children }: { children: ReactNode }) => <div className="flex min-h-9 items-center justify-center"><p className={cn(PICTURE_LINE, "text-center")}>{children}</p></div>;

function OwnTab({ bot, wide, using }: { bot: Bot; wide: boolean; using: ComputerInUse }) {
  const [ended, setEnded] = useState(false);
  const [last, setLast] = useState<{ hadPicture: boolean; refusal?: string }>({ hadPicture: true });
  const noAnswer = !last.hadPicture && !last.refusal;
  useEffect(() => {
    const again = () => setEnded(false);
    return listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "computer-use" && frame.threadId === bot.threadId) again(); }, onMissedFrames: again });
  }, [bot.threadId]);
  useEffect(() => {
    if (!ended) return;
    const again = () => setEnded(false);
    if (last.refusal) {
      window.addEventListener("focus", again);
      return () => window.removeEventListener("focus", again);
    }
    const timer = setTimeout(again, RECONNECT_MS);
    return () => clearTimeout(timer);
  }, [ended, last]);
  if (ended) return <Resting bot={bot} wide={wide} using={using}>{last.refusal ?? (noAnswer ? t("deviceScreen.noAnswer", { name: using.name }) : t("browser.panel.connecting"))}</Resting>;
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col gap-1.5", wide && "overflow-y-auto px-3 pb-3")}>
      <LocalBrowserLive bot={bot} wide={wide} computerInUse={using} lastViewHadNoPicture={noAnswer} onEnded={(hadPicture, refusal) => { setEnded(true); setLast({ hadPicture, refusal }); }} />
      {wide && <Under>{botUsing(bot, using)}</Under>}
    </div>
  );
}

function Screen({ bot, wide, using }: { bot: Bot; wide: boolean; using: ComputerInUse }) {
  const devices = useDevices().value?.devices;
  if (!devices) return null;
  const device = devices.find(({ id }) => id === using.deviceId);
  const watchable = !device || hasWatchableScreen(device);
  const inApp = canWatchScreens();
  if (inApp && device && watchable && !device.self) return <Watched device={device} bot={bot} />;
  return (
    <Resting bot={bot} wide={wide} using={using}>
      {t(inApp && device?.self ? "computer.watch.here" : watchable ? "computer.watch.inApp" : "computer.watch.notYet")}
    </Resting>
  );
}

function Watched({ device, bot }: { device: WireDevice; bot: Bot }) {
  useEffect(() => {
    const screen = deviceScreen(device.id);
    if (!screen.read().watching) screen.watch();
  }, [device.id]);
  return <DeviceScreenView device={device} bots={[bot]} botAtWork={bot} />;
}

const Named = ({ bot, wide, using, children }: { bot: Bot; wide: boolean; using: ComputerInUse; children: ReactNode }) => (
  <div className={cn("flex min-w-0 flex-1 flex-col gap-1.5", wide && "overflow-y-auto px-3 pb-3")}>
    {!wide && <div className="flex h-8 items-center"><BotLine bot={bot}>{botUsing(bot, using)}</BotLine></div>}
    {children}
    {wide && <Under>{botUsing(bot, using)}</Under>}
  </div>
);

const Resting = ({ bot, wide, using, children }: { bot: Bot; wide: boolean; using: ComputerInUse; children: ReactNode }) => (
  <Named bot={bot} wide={wide} using={using}>
    <div data-panel-screen="" className={COMPUTER_FRAME_CLASS} style={{ aspectRatio: String(COMPUTER_SCREEN_ASPECT) }}>
      <BotAvatar bot={bot} size={32} animated={false} />
      <span className="max-w-[80%] text-pretty text-ink-secondary">{children}</span>
    </div>
  </Named>
);
