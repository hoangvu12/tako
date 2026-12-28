import { useEffect, useState } from "react";
import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";
import { Window } from "@/components/molecules/Window";

const IslandIntro = lazyScreen("IslandIntro", async () => (await import("./IslandIntro")).IslandIntro);

const OPEN = "tako:island-intro";
let waiting: (() => void)[] = [];

/** Plays the notch and dock step again over the app (Settings → Appearance); resolves once it closes. */
export function openIslandIntro(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    window.dispatchEvent(new Event(OPEN));
  });
}

declare global {
  interface Window {
    /** dev builds only: plays the notch and dock step from the console */
    takoIslandIntro?: () => Promise<void>;
  }
}

export function IslandIntroHost() {
  const [run, setRun] = useState(0);
  useEffect(() => {
    const open = () => setRun((now) => (now > 0 ? now : Date.now()));
    window.addEventListener(OPEN, open);
    if (import.meta.env.DEV) window.takoIslandIntro = openIslandIntro;
    return () => window.removeEventListener(OPEN, open);
  }, []);
  if (!run) return null;
  const close = () => {
    setRun(0);
    const done = waiting;
    waiting = [];
    done.forEach((resolve) => resolve());
  };
  return (
    <Window size="screen" aria-labelledby="island-intro-title" onClose={close} className="flex-row overflow-y-auto bg-transparent">
      <IslandIntro key={run} titleId="island-intro-title" onDone={close} />
    </Window>
  );
}
