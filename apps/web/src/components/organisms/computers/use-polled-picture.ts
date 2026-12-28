import { useEffect, useRef, useState } from "react";
import { LocalizedPanelError } from "@/lib/computer-messages";
import { listenLiveFrames } from "@/lib/live-events";
import { isRemoteScreenshotContention } from "@/lib/remote-desktop";
import { pictureOfBotComputer } from "@/state/server-data/bot-computer";
import { ApiError, type Bot } from "@/state/store";

export function usePolledPicture({ bot, connectionKey, isReady, isPaused }: {
  bot: Bot;
  connectionKey: string;
  isReady: boolean;
  isPaused: boolean;
}) {
  const [frame, setFrame] = useState<{ of: string; png: string; mime: string } | null>(null);
  const [isFailing, setIsFailing] = useState(false);
  const lastLiveAt = useRef(0);
  const previewBusy = useRef(bot.busy);
  useEffect(() => { previewBusy.current = bot.busy; }, [bot.busy]);
  useEffect(() => {
    lastLiveAt.current = 0;
    if (!isReady) return;
    return listenLiveFrames({ screens: true,
      onFrame: (frame) => {
        if (frame.kind !== "screen" || frame.botId !== bot.id || frame.threadId !== bot.threadId) return;
        lastLiveAt.current = Date.now();
        setFrame({ of: connectionKey, png: frame.png, mime: frame.mime ?? "image/png" });
        setIsFailing(false);
      },
    });
  }, [isReady, bot.id, bot.threadId, connectionKey]);

  useEffect(() => {
    if (!isReady || isPaused) return;
    let inFlight = false;
    let lastAttemptAt = -Infinity;
    let retryDelay: number | null = null;
    let contentionSince: number | null = null;
    const controller = new AbortController();
    setIsFailing(false);
    const shoot = async () => {
      if (inFlight || controller.signal.aborted) return;
      if (Date.now() - lastAttemptAt < (retryDelay ?? (previewBusy.current ? 4000 : 30_000))) return;
      if (previewBusy.current && Date.now() - lastLiveAt.current < 10_000) return;
      inFlight = true;
      retryDelay = null;
      const startedAt = Date.now();
      try {
        const { png, format } = await pictureOfBotComputer(bot.id, bot.threadId, controller.signal);
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (typeof png !== "string" || !png.trim()) throw new LocalizedPanelError("computer.err.emptyFrame");
          setFrame({ of: connectionKey, png, mime: format === "jpeg" ? "image/jpeg" : "image/png" });
          setIsFailing(false);
          contentionSince = null;
        }
      } catch (e) {
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (e instanceof ApiError && isRemoteScreenshotContention(e)) {
            retryDelay = 1000;
            contentionSince ??= Date.now();
            setIsFailing(Date.now() - contentionSince >= 10_000);
          } else {
            contentionSince = null;
            setIsFailing(true);
          }
        }
      } finally {
        inFlight = false;
        lastAttemptAt = Date.now();
      }
    };
    void shoot();
    const timer = setInterval(shoot, 1000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [isReady, isPaused, bot.id, bot.threadId, connectionKey]);

  return { frame, isFailing };
}
