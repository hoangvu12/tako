import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["note", "small", "label", "body", "lead", "title", "heading"],
      radius: ["square", "field", "menu", "window", "card", "tile", "open-card"],
      ease: ["sharp", "enter", "drawer", "quint", "spring", "thumb", "release", "pop"],
    },
    classGroups: {
      z: [{ z: ["raised", "bar", "drawer", "window", "dialog", "viewer", "confirm", "cover"] }],
      duration: [{ duration: ["fast", "base", "slow"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
