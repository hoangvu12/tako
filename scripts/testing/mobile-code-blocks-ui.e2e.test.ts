import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../control-tako.ts";
import { MOUSE_POINTER, openChromeTab, seeNotices, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping mobile code-block UI: set TAKO_UI_E2E=1 for isolated browser qualification");

const snippets = [
  "  First plaintext block\n    Keep this indentation.\n\n",
  `const message = "${"a_long_value_".repeat(30)}";\nconsole.log(message);`,
  `unknown-language ${"unbroken".repeat(50)}\n  Preserve the second line.`,
  "No language was specified.\n  This belongs only to the fourth block.",
  "indented block\n  preserved second line",
];
const reply = [
  "These independent examples have their own controls.",
  `\`\`\`text\n${snippets[0]}\n\`\`\``,
  `\`\`\`typescript\n${snippets[1]}\n\`\`\``,
  `\`\`\`unrecognised-fixture-language\n${snippets[2]}\n\`\`\``,
  `\`\`\`\n${snippets[3]}\n\`\`\``,
  snippets[4].split("\n").map(line => `    ${line}`).join("\n"),
  "This neighboring prose must never be copied with a block.",
].join("\n\n");
const blocks = `Array.from(document.querySelectorAll('.chat-md .chat-code-block'))`;
const COPY = `[data-code-plate] button[aria-label="Copy code"],[data-code-plate] button[aria-label="Copied to clipboard"],[data-code-plate] button[aria-label="Could not copy"]`;

(enabled ? it : it.skip)("keeps each mobile text/code block copyable and reachable without hover", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let tab: GalleryTab | undefined;
  let evidence: string | undefined;
  const receipts: Record<string, any> = { geometry: [], copied: [], clipboard: "Chrome Clipboard API read/write after real pointer events; permission granted only to the isolated fixture origin; refusal stubbed afterward" };
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("This recipe needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_REPLIES: JSON.stringify([reply]) });
    evidence = process.env.TAKO_MOBILE_BLOCKS_EVIDENCE_DIR || join(process.env.TAKO_UI_EVIDENCE_DIR || dirname(fixture.info.logPath), "mobile-code-blocks");
    mkdirSync(evidence, { recursive: true });
    const save = () => writeFileSync(join(evidence!, "receipt.json"), JSON.stringify(receipts, null, 2));
    const api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    for (const bot of bots.filter((bot: { defaultBot?: unknown }) => bot.defaultBot)) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const created = await runControlTako(["new-bot", "--name", "Pepper", "--url", fixture.info.url]) as { bot: { id: string; activeTaskId: string } };
    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__mobile-blocks.html", title: "Isolated mobile code blocks", logLevel: "warn" });
    // Any touch-emulation call, even one that turns it off, swaps the mouse pointer for the host's own, so the desktop pass
    // below runs before touch emulation is ever touched.
    tab = await openChromeTab(tools.chrome, join(fixture.info.dataDir, "chrome"), fixture.info.dataDir, [MOUSE_POINTER]);
    const { request, evaluate } = tab;
    const screenshot = async (name: string) => {
      const shot = await request("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(evidence!, name), Buffer.from(shot.data, "base64"));
    };
    await request("Emulation.setDeviceMetricsOverride", { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.requestBrowser("Browser.grantPermissions", { origin: new URL(preview.previewUrl).origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    // the notices are not this test's subject, and on a phone one covers the last block.
    await seeNotices(tab, NOTICES);
    await request("Page.navigate", { url: preview.previewUrl });
    await expect.poll(() => evaluate(`Boolean(document.querySelector('textarea[aria-label="Message Pepper"]'))`), { timeout: 120_000 }).toBe(true);
    await evaluate(`document.querySelector('textarea[aria-label="Message Pepper"]').focus()`);
    await request("Input.insertText", { text: "Show separate text and code examples" });
    await request("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await request("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    const settled = await runControlTako(["wait", "--bot", created.bot.id, "--task", created.bot.activeTaskId, "--timeout", "60", "--url", fixture.info.url]);
    receipts.settled = settled;
    await expect.poll(() => evaluate(`${blocks}.length`), { timeout: 30_000 }).toBe(snippets.length);
    await expect.poll(() => evaluate(`${blocks}[1].querySelector('pre')?.classList.contains('shiki')`), { timeout: 30_000 }).toBe(true);
    receipts.highlighted = true;
    await evaluate(`window.fixtureClipboardWrite = navigator.clipboard.writeText.bind(navigator.clipboard); true`);
    const geometry = () => evaluate(`(() => {
      const rect = element => { const r = element.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height }; };
      return { width:innerWidth, pageWidth:document.documentElement.scrollWidth, coarse:matchMedia('(pointer:coarse)').matches, hover:matchMedia('(hover:hover)').matches,
        blocks:${blocks}.map(card => ({ ...rect(card), plateShown:getComputedStyle(card.querySelector('[data-code-plate]')).opacity === '1',
          buttons:Array.from(card.querySelectorAll('[data-code-plate] button')).map(button=>({ ...rect(button), label:button.getAttribute('aria-label') })) })) };
    })()`);
    const tap = async (index: number, touch = true) => {
      let position: { x: number; y: number; hit: boolean };
      await expect.poll(async () => {
        position = await evaluate(`(async () => { const card=${blocks}[${index}]; const button=card.querySelector(${JSON.stringify(COPY)}); if(!button) throw new Error('Missing copy control'); button.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'}); await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); const before=button.getBoundingClientRect(); await new Promise(requestAnimationFrame); const r=button.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; const stable=Math.abs(before.x-r.x)<0.25&&Math.abs(before.y-r.y)<0.25; return {x,y,hit:stable&&button.contains(document.elementFromPoint(x,y))}; })()`);
        return position.hit;
      }, { timeout: 10_000 }).toBe(true);
      if (touch) {
        await request("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: position!.x, y: position!.y }] });
        await request("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await request("Input.dispatchMouseEvent", { type: "mouseMoved", x: position!.x, y: position!.y });
        await request("Input.dispatchMouseEvent", { type: "mousePressed", x: position!.x, y: position!.y, button: "left", clickCount: 1 });
        await request("Input.dispatchMouseEvent", { type: "mouseReleased", x: position!.x, y: position!.y, button: "left", clickCount: 1 });
      }
    };
    for (const [width, height, touch] of [[1100, 900, false], [390, 844, true], [320, 740, true], [844, 390, true]] as const) {
      if (touch) await request("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      await request("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: touch });
      await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
      await expect.poll(() => evaluate(`(async () => {
        const card=${blocks}[0]; card.scrollIntoView({behavior:'instant',block:'start'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const before=card.getBoundingClientRect(); await new Promise(requestAnimationFrame);
        const after=card.getBoundingClientRect();
        return after.top>=0&&after.top<innerHeight/2&&Math.abs(before.top-after.top)<0.25;
      })()`), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => evaluate("innerWidth")).toBe(width);
      // on a touch screen the plate shows without hover; with a mouse it waits for one
      if (touch) await expect.poll(async () => (await geometry()).blocks.every((card: { plateShown: boolean }) => card.plateShown)).toBe(true);
      const layout = await geometry();
      receipts.geometry.push(layout);
      await screenshot(`${touch ? "touch" : "desktop"}-${width}.png`);
      save();
      expect(layout.pageWidth).toBeLessThanOrEqual(width);
      expect(layout.coarse).toBe(touch);
      expect(layout.hover).toBe(!touch);
      for (const card of layout.blocks) {
        expect(card.left).toBeGreaterThanOrEqual(0);
        expect(card.right).toBeLessThanOrEqual(width);
        expect(card.buttons.some((button: { label: string }) => ["Copy code", "Copied to clipboard", "Could not copy"].includes(button.label))).toBe(true);
        for (const button of card.buttons) {
          expect(button.left).toBeGreaterThanOrEqual(card.left);
          expect(button.right).toBeLessThanOrEqual(card.right);
          // the plate's keys: 20 or 24 px with a mouse, 28 or 32 px on touch (CodeBlock.tsx)
          expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(touch ? 27.5 : 19.5);
        }
      }
      await tap(0, touch);
      await expect.poll(() => evaluate("navigator.clipboard.readText()")).toBe(snippets[0]);
    }
    await request("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await request("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    for (let index = 0; index < snippets.length; index++) {
      await tap(index);
      await expect.poll(() => evaluate("navigator.clipboard.readText()")).toBe(snippets[index]);
      receipts.copied.push({ index, text: await evaluate("navigator.clipboard.readText()") });
    }
    const feedbackLayout = () => evaluate(`(() => { const card=${blocks}[0]; const button=card.querySelector(${JSON.stringify(COPY)}); const c=card.getBoundingClientRect(), b=button.getBoundingClientRect(); return {height:c.height,buttonWidth:b.width,buttonHeight:b.height,left:b.left-c.left,top:b.top-c.top}; })()`);
    const status = () => evaluate(`${blocks}[0].querySelector('[role="status"]')?.textContent ?? null`);
    await expect.poll(status, { timeout: 5_000 }).toBe(null);
    const beforeFeedback = await feedbackLayout();
    await evaluate(`Object.defineProperty(navigator.clipboard, 'writeText', { configurable:true,value:async()=>{throw new Error('fixture denial');} }); true`);
    await tap(0);
    await expect.poll(status).toBe("Could not copy");
    expect(await feedbackLayout()).toEqual(beforeFeedback);
    receipts.failureFeedback = true;
    await evaluate(`Object.defineProperty(navigator.clipboard, 'writeText', { configurable:true,value:window.fixtureClipboardWrite }); true`);
    await tap(0);
    await expect.poll(status).toBe("Copied to clipboard");
    expect(await feedbackLayout()).toEqual(beforeFeedback);
    receipts.successFeedback = true;
    await expect.poll(status, { timeout: 5_000 }).toBe(null);
    expect(await feedbackLayout()).toEqual(beforeFeedback);
    receipts.feedbackLayoutStable = true;
    await request("Emulation.setTouchEmulationEnabled", { enabled: false });
    await request("Emulation.setDeviceMetricsOverride", { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    // with a mouse and no hover, Tab reaches each block's copy key and shows it with a focus look
    await evaluate(`${blocks}[0].querySelector(${JSON.stringify(COPY)}).focus(); true`);
    // a scrollable code body takes a Tab stop of its own, so this walks on until the next block's copy key has focus
    for (let presses = 0; presses < 6; presses++) {
      await request("Input.dispatchKeyEvent", { type:"keyDown", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
      await request("Input.dispatchKeyEvent", { type:"keyUp", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
      if (await evaluate(`Boolean(document.activeElement.closest('[data-code-plate]'))`)) break;
    }
    const focus = await evaluate(`(() => { const el=document.activeElement; const plate=el.closest('[data-code-plate]'); return {label:el.getAttribute('aria-label'),block:${blocks}.indexOf(el.closest('.chat-code-block')),visible:el.matches(':focus-visible'),ring:getComputedStyle(el).boxShadow,plate:plate?getComputedStyle(plate).opacity:null}; })()`);
    expect(focus.label).toBe("Copy code");
    expect(focus.block).toBe(1);
    expect(focus.visible).toBe(true);
    expect(focus.ring).not.toBe("none");
    await expect.poll(() => evaluate(`getComputedStyle(document.activeElement.closest('[data-code-plate]')).opacity`)).toBe("1");
    receipts.keyboardFocus = focus;
    receipts.completed = true;
    save();
    console.log(`Mobile code-block evidence: ${evidence}`);
  } finally {
    await tab?.close();
    const closed = await Promise.allSettled([preview?.close(), fixture?.close()]);
    if (evidence) {
      receipts.cleanup = { chromeExited: !tab || tab.chrome.exitCode !== null || tab.chrome.signalCode !== null, serverExited: !fixture || fixture.child.exitCode !== null || fixture.child.signalCode !== null, dataRemoved: !fixture || !existsSync(fixture.info.dataDir) };
      writeFileSync(join(evidence, "receipt.json"), JSON.stringify(receipts, null, 2));
      expect(receipts.cleanup).toEqual({ chromeExited: true, serverExited: true, dataRemoved: true });
    }
    expect(closed.filter(result => result.status === "rejected")).toEqual([]);
  }
}, 360_000);
