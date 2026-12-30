import { useEffect, useRef, useState } from "react";

import { speaker } from "@/lib/tts";

interface Playing { id: string; phase: "waiting" | "playing" | "failed"; heard: number }

export function usePlayer() {
  const [now, setNow] = useState<Playing | null>(null);
  const stops = useRef<(() => void) | null>(null);
  const stop = () => {
    stops.current?.();
    stops.current = null;
    setNow(null);
  };
  useEffect(() => () => stops.current?.(), []);
  const play = (id: string, url: string, seconds: number) => {
    stop();
    const sound = new Audio(url), giveBackVoice = speaker.claimExternalVoice(stop);
    let isOver = false;
    stops.current = () => { isOver = true; sound.pause(); giveBackVoice(); };
    const show = (phase: Playing["phase"]) => { if (!isOver) setNow({ id, phase, heard: Math.min(1, sound.currentTime / seconds) }); };
    const fail = () => { if (isOver) return; stop(); setNow({ id, phase: "failed", heard: 0 }); };
    sound.ontimeupdate = () => show("playing");
    sound.onended = () => { if (!isOver) stop(); };
    sound.onerror = fail;
    show("waiting");
    sound.play().then(() => show("playing"), fail);
  };
  return {
    of: (id: string): Playing | null => (now?.id === id ? now : null),
    toggle: (id: string, url: string, seconds: number) => { if (now?.id === id && now.phase !== "failed") stop(); else play(id, url, seconds); },
    stop,
  };
}

export type Player = ReturnType<typeof usePlayer>;
