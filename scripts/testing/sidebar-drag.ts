import { setTimeout as delay } from "node:timers/promises";
import type { HeadlessPage } from "./headless-chrome.ts";

type Point = { x: number; y: number };

export function sidebarDrag({ send, evaluate, capture }: HeadlessPage, ids: Record<string, string>) {
  const mouse = (type: string, x: number, y: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  return {
    mouse,
    centre: (name: string): Promise<Point> => evaluate(`(() => { const box = document.querySelector('[data-sidebar-bot-row="${ids[name]}"]').getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`),
    lifted: (): Promise<boolean> => evaluate(`Boolean(document.querySelector('[data-bot-lifted]'))`),
    async photograph(): Promise<Buffer> {
      return capture(await evaluate(`(() => { const box = document.querySelector('aside[data-sidebar]').getBoundingClientRect(); return { x: box.left, y: box.top, width: box.width, height: Math.min(box.height, 520) }; })()`));
    },
    async dragAndHold(from: Point, to: Point, steps = 12): Promise<void> {
      await mouse("mousePressed", from.x, from.y);
      await mouse("mouseMoved", from.x, from.y + Math.sign(to.y - from.y) * 6);
      await delay(60);
      for (let step = 1; step <= steps; step++) {
        await mouse("mouseMoved", from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
        await delay(24);
      }
      await delay(260);
    },
  };
}
