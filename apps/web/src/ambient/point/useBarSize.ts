import { useLayoutEffect, useRef, useState } from "react";
import { ZOOM } from "./motion";

const HOME_WIDTH = 625 / ZOOM;
const LEAST = 280, WIDEST = 440, STEP = 24, BESIDE_WORDS = 128, WORDS_INSET = 32;
const ONE_ROW = 48, STACKED = 67, LINE = 22, MOST_LINES = 6;

export interface BarSize {
  width: number;
  height: number;
  isStacked: boolean;
}

export function useBarSize(text: string, isHome: boolean, room: number) {
  const measure = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<BarSize>({ width: isHome ? HOME_WIDTH : LEAST, height: ONE_ROW, isStacked: false });
  useLayoutEffect(() => {
    const words = measure.current!, one = isHome ? HOME_WIDTH : LEAST;
    words.style.width = "max-content";
    const isStacked = text.includes("\n") || words.offsetWidth > one - BESIDE_WORDS - 8;
    const fitting = Math.ceil((BESIDE_WORDS + words.offsetWidth + 10) / STEP) * STEP;
    const width = isHome ? HOME_WIDTH : isStacked ? Math.max(LEAST, Math.min(fitting, WIDEST, room / ZOOM)) : LEAST;
    words.style.width = `${width - WORDS_INSET}px`;
    const lines = Math.min(MOST_LINES, Math.round(words.offsetHeight / LINE));
    setSize({ width, height: isStacked ? STACKED + LINE * lines : ONE_ROW, isStacked });
  }, [text, isHome, room]);
  return { size, measure };
}
