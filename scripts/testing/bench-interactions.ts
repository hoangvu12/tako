import { setTimeout as sleep } from "node:timers/promises";
import { TRANSCRIPT_BOX, type Page } from "./bench-desktop-page.ts";

interface Event { name: string; pid: number; tid: number; ts: number; dur: number; tdur?: number }

function summarize(events: Event[]) {
  const marks = events.filter(e => e.name === "bench-frame").sort((a,b) => a.ts - b.ts);
  if (marks.length < 2) throw new Error(`Missing frame markers: ${marks.length}`);
  const main = events.filter(e => e.pid === marks[0]!.pid && e.tid === marks[0]!.tid && e.dur > 0);
  const taskName = main.some(e => e.name === "RunTask") ? "RunTask" : "ThreadControllerImpl::RunTask";
  const tasks = main.filter(e => e.name === taskName).sort((a,b) => a.ts-b.ts || b.dur-a.dur);
  let endOfTask = 0;
  const outer = tasks.filter(task => {
    if (task.ts < endOfTask) return false;
    endOfTask = task.ts + task.dur;
    return true;
  });
  if (!tasks.length) throw new Error(`Missing main-thread tasks: ${[...new Set(main.map(e => e.name))]}`);
  const boundaries = marks.map(m => outer.find(t => t.ts <= m.ts && t.ts + t.dur >= m.ts)?.ts ?? m.ts);
  const samples = boundaries.slice(1).map((end,i) => {
    const start = boundaries[i]!;
    const frame = main.filter(e => e.ts >= start && e.ts < end);
    const cost = (name: string) => frame.reduce((n,e) => n + (e.name === name ? e.tdur ?? e.dur : 0), 0) / 1000;
    return { work: outer.reduce((total,t) => total + (t.ts >= start && t.ts < end ? t.tdur ?? t.dur : 0), 0)/1000, style: cost("UpdateLayoutTree"), layout: cost("Layout"), paint: cost("Paint"), script: cost("FunctionCall"), interval: (marks[i+1]!.ts - marks[i]!.ts)/1000 };
  });
  const values = samples.map(s => s.work).sort((a,b) => a-b);
  return { frames: samples.length, p95: values[Math.ceil(values.length * .95)-1], worst: values.at(-1), dropped: samples.reduce((n,s) => n + Math.max(0, Math.round(s.interval / (1000/60))-1),0), samples };
}

export interface Counters { rows: number; nodes: number; commits: number; components: number; renders: Record<string, number>; forNothing: Record<string, number>; why: Record<string, Record<string, number>>; mounts: Record<string, number>; self: Record<string, number>; react: number; probe: number }
export type Measured = Counters & ReturnType<typeof summarize>;

export function recorder(page: Page) {
  const results: Record<string, Measured> = {};
  const click = (selector: string) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const expect = async (condition: string) => {
    if (!await page.waitFor(condition, 3000)) throw new Error(`${condition}: ${await page.evaluate(`JSON.stringify([...document.querySelectorAll('button,[role=menuitem]')].map(e=>e.ariaLabel||e.textContent.slice(0,30)).slice(-45))`)}`);
  };
  async function measure(name: string, action: () => Promise<unknown>, tail = 350) {
    const events: Event[] = [];
    const off = page.on("Tracing.dataCollected", p => events.push(...p.value as Event[]));
    let done!: () => void;
    const complete = new Promise<void>(resolve => { done = resolve; });
    const stop = page.on("Tracing.tracingComplete", done);
    await page.send("Tracing.start", { categories: "-*,devtools.timeline,disabled-by-default-devtools.timeline,toplevel,blink.user_timing" });
    await page.evaluate(`new Promise(resolve => { const b=window.__bench; b.reset(); b.recording=true; function tick(){ performance.mark('bench-frame'); if(b.recording) requestAnimationFrame(tick); resolve(true) } requestAnimationFrame(tick) })`);
    await action();
    if (tail) await sleep(tail);
    const counters = await page.evaluate<Counters>(`new Promise(resolve => requestAnimationFrame(() => { const b=window.__bench; b.recording=false; resolve({rows:document.querySelectorAll('[data-mid]').length, nodes:document.querySelectorAll('[role=log] *').length, commits:b.commits, components:b.renderedTotal, renders:b.renders, mounts:b.mounts, forNothing:b.forNothing, why:b.why, self:b.selfMs, react:b.commitMs, probe:b.probeMs}) }))`);
    await page.send("Tracing.end");
    await complete;
    off(); stop();
    const {samples, ...summary} = summarize(events);
    console.error(name, summary);
    results[name] = { ...summary, ...counters, samples };
  }
  return { results, click, expect, measure };
}

export async function interactions(page: Page, seed: { bigBotId: string; otherBotId: string; bigLastMessageId: string }, stream: () => Promise<void>) {
  const { results, click, expect, measure } = recorder(page);
  const long = `document.querySelector('[data-mid="${seed.bigLastMessageId}"]')`;
  await click(`[data-sidebar-bot-row="${seed.bigBotId}"]`);
  await expect(long);
  await sleep(600);
  const drag = async (edge: string, delta: number) => {
    const vertical = edge === "composer";
    for (let n=1; n<=20; n++) {
      const position = () => page.evaluate<{x:number;y:number;height:number}>(`(() => { const r=document.querySelector('[data-${edge}-resize]').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,height:document.querySelector('[data-tour=composer] textarea').offsetHeight} })()`);
      const {x,y,height} = await position();
      const mouse = (type: string, shift: number) => page.send("Input.dispatchMouseEvent", {type, x:vertical ? x : x+shift, y:vertical ? y+shift : y, button:"left", buttons:type === "mouseReleased" ? 0 : 1, clickCount:1});
      const distance = n%2 ? delta : -delta;
      await measure(`${edge}-${n}`, async () => {
        await mouse("mousePressed",0);
        for (let i=1;i<=16;i++) await mouse("mouseMoved",distance*i/16);
        await mouse("mouseReleased",distance);
      }, 30);
      const end = await position();
      const moved = vertical ? height-end.height : end.x-x;
      if (Math.abs(moved-distance)>3) throw new Error(`${edge} moved ${moved} instead of ${distance}`);
    }
  };
  const pill = "[data-chathead-pill]";
  await measure("open", () => click(pill));
  await expect(`document.querySelector('[data-panel-resize]')`);
  await drag("panel",-96);
  await measure("tab", () => click("[data-panel-tabs] [data-tab=advanced]"));
  await expect(`document.querySelector('[data-panel-tabs] [data-tab=advanced][aria-selected=true]')`);
  await measure("hide", () => click(pill));
  await expect(`!document.querySelector('[data-panel-resize]')`);
  await drag("sidebar",96);
  await drag("composer",-96);
  await measure("switch", () => click(`[data-sidebar-bot-row="${seed.otherBotId}"]`));
  await expect(`!${long} && document.querySelector('[data-mid]')`);
  await measure("long", () => click(`[data-sidebar-bot-row="${seed.bigBotId}"]`));
  await expect(long);
  const box = await page.evaluate<{x:number;y:number;top:number}>(TRANSCRIPT_BOX);
  await measure("scroll", async () => {
    for(let i=0;i<60;i++) {
      await page.send("Input.dispatchMouseEvent", {type:"mouseWheel",x:box.x,y:box.y,deltaX:0,deltaY:-300});
      await sleep(16);
    }
  });
  await expect(`window.__benchScroller.scrollTop < ${box.top}`);
  await page.evaluate("window.__benchScroller.scrollTop=window.__benchScroller.scrollHeight");
  await sleep(500);
  await measure("stream", stream, 0);
  await page.evaluate(`document.querySelector('[data-tour=composer] textarea').focus()`);
  await measure("type", async () => {
    for (const text of "Write a report please") { await page.send("Input.insertText", {text}); await sleep(50); }
  });
  await expect(`document.querySelector('[data-tour=composer] textarea').value.endsWith('please')`);
  await measure("fold", () => click('[aria-label="Collapse sidebar"]'));
  await expect(`document.querySelector('[aria-label="Expand sidebar"]')`);
  await click('[aria-label="Expand sidebar"]');
  await sleep(500);
  await click("[data-sidebar-account]");
  await expect(`document.querySelector('[role=menuitem]')`);
  await measure("settings", () => page.evaluate(`[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.includes('Settings')).click()`));
  await expect(`document.querySelector('[data-settings-sheet]')`);
  return results;
}
