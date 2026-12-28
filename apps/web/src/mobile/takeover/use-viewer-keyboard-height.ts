import { useState, useEffect } from "react";
import { keyboardInset } from "@/lib/phone-viewport";
import type { MobilePlatform } from "../platform";

export function useViewerKeyboardHeight(platform: MobilePlatform): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (platform.onKeyboard) {
      return platform.onKeyboard((frame) => {
        if (frame.lift !== undefined) return;
        setHeight(frame.height > 0 ? frame.height : 0);
      });
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => setHeight(keyboardInset(window.innerHeight, vv));
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, [platform]);
  return height;
}
