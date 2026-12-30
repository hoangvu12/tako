import { useEffect, useState } from "react";

export type ColorScheme = "light" | "dark";

export function readColorScheme(element: Element | null = typeof document === "undefined" ? null : document.documentElement): ColorScheme {
  if (!element) return "dark";
  return window.getComputedStyle(element).getPropertyValue("--code-color-scheme").trim() === "light" ? "light" : "dark";
}

const readAppFont = () => (typeof document === "undefined" ? "" : window.getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim());

function useLook<Part>(read: () => Part): Part {
  const [part, setPart] = useState(read);
  useEffect(() => {
    const update = () => setPart(read());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin", "data-font"] });
    return () => observer.disconnect();
  }, [read]);
  return part;
}

const readAppScheme = () => readColorScheme();
export const useColorScheme = (): ColorScheme => useLook(readAppScheme);
export const useAppFont = (): string => useLook(readAppFont);
