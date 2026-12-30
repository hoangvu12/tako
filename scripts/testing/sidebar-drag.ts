import { setTimeout as delay } from "node:timers/promises";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../control-tako.ts";
import { openHeadlessChrome, type HeadlessPage } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";

const NAMES = ["Atlas", "Bea", "Cleo", "Dodo", "Echo"];
type SidebarBot = { id: string; name: string; section?: string };

export async function addColoredBots(url: string, colors: Record<string, string>) {
  const api = fixtureApi(url, { headers: { origin: url } });
  const names = Object.keys(colors);
  for (const name of names) await runControlTako(["new-bot", "--name", name, "--url", url]);
  await api("PATCH", "/api/config", { language: "en" });
  const { bots } = await api("GET", "/api/bots?messages=0") as { bots: Array<{ id: string; name: string }> };
  const ids = Object.fromEntries(names.map((name) => [name, bots.find((bot) => bot.name === name)!.id]));
  for (const name of names) await api("PATCH", `/api/bots/${ids[name]}`, { color: colors[name] });
  return { api, bots, ids };
}

export async function openSidebarOfFive({ ports, profile, order }: { ports: string; profile: string; order: "recent" | "custom" }) {
  let fixture: VerificationServer | undefined, ui: MountedPreview | undefined, page: HeadlessPage | undefined;
  const close = async () => {
    await page?.close();
    await ui?.close();
    await fixture?.close();
  };
  try {
    fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_PORTS: process.env.TAKO_TEST_PORTS ?? ports });
    const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
    for (const name of NAMES) await runControlTako(["new-bot", "--name", name, "--url", fixture.info.url]);
    await api("PATCH", "/api/config", { language: "en" });
    const wire = async () => (await api("GET", "/api/bots?messages=0") as { bots: SidebarBot[] }).bots;
    const all = await wire();
    const ids = Object.fromEntries(NAMES.map((name) => [name, all.find((bot) => bot.name === name)!.id]));
    await api("POST", "/api/sidebar-sections", { name: "Work", botIds: [ids.Dodo, ids.Echo] });
    if (order === "custom") {
      const mine = NAMES.map((name) => ids[name]!);
      await api("PUT", "/api/bots/order", { botIds: [...mine, ...all.map((bot) => bot.id).filter((id) => !mine.includes(id))] });
    }
    ui = await mountPreview(fixture, { entry: "/scripts/testing/sidebar-groups-preview.tsx", route: "/__sidebar-groups.html", title: "Isolated sidebar drag", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until } = page;
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
    await send("Page.navigate", { url: `${ui.previewUrl}?skin=daylight` });
    await until(`document.querySelector('[data-sidebar-bot-row="${ids.Echo}"]')`);
    await evaluate(`localStorage.setItem("tako.sidebarBotOrder", "${order}"); window.dispatchEvent(new Event("tako-sidebar-bot-order"))`);
    if (order === "custom") await until(`document.querySelector('[data-bot-reorder-row="${ids.Echo}"]')`);
    await delay(800);
    return { wire, ids, page, close };
  } catch (error) {
    await close();
    throw error;
  }
}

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
