import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { wrapHtmlFragment } from "../../../packages/shared/app.ts";
import { botHtmlDocument } from "../../../packages/shared/app-frame/document.ts";
import { launchVerificationServer, runControlTako } from "../../../scripts/control-tako.ts";
import { CHROME_PATH } from "../../../scripts/testing/headless-chrome.ts";
import { decodePng } from "../../../scripts/testing/png.ts";
import { listProcesses, userDataDirOf } from "../testing/chrome-processes.ts";
import { createPageLooker } from "./look.ts";
import type { Look } from "./seen.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the page check e2e: no Chrome at TAKO_CDP_CHROME");

type Seen = Extract<Look, { ok: true }>;

const colorAt = (png: string, x: number, y: number) => `#${decodePng(Buffer.from(png, "base64")).pixel(x, y).map((part) => part.toString(16).padStart(2, "0")).join("")}`;

describe.skipIf(!enabled)("a look at a page in the hidden browser", () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-page-look-"));
  const looker = createPageLooker({ browser: () => CHROME_PATH, folder });
  afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

  async function lookAt(page: string, skin?: string): Promise<Seen> {
    const html = wrapHtmlFragment(page);
    const document = botHtmlDocument({ messageId: "check", rev: 0, html });
    const look = await looker({ document, linesBefore: document.srcdoc.split("\n").length - html.split("\n").length, ...(skin ? { skin } : {}) });
    if (!look.ok) throw new Error(look.why);
    return look;
  }

  it("gives a page that sets nothing the chat's colors, dark in the chat and light on the phone, and leaves nothing behind", async () => {
    const { picture, seen } = await lookAt("<p>Hello</p>");
    expect(seen).toMatchObject([{ width: 560, scheme: "dark", problems: [], tooWide: [], stillLoading: false }, { width: 328, scheme: "light", problems: [], tooWide: [], stillLoading: false }]);
    expect([colorAt(picture, 300, 24), colorAt(picture, 700, 24)]).toEqual(["#121212", "#fdfdfd"]);
    expect(readdirSync(folder)).toEqual([]);
    expect(((await listProcesses()) ?? []).filter((one) => userDataDirOf(one)?.startsWith(folder))).toEqual([]);
  }, 60_000);

  it("leaves a page's own look alone", async () => {
    const { picture } = await lookAt("<style>body{margin:0;background:#0a7a3c}</style><canvas height=200></canvas>");
    expect(colorAt(picture, 300, 100)).toBe("#0a7a3c");
  }, 60_000);

  it("names the script error with its line, what did not load, what the sandbox blocks and what is too wide", async () => {
    const { seen } = await lookAt("<p>Prices</p>\n<script>\nnotThere.push(1);\n</script><img src=\"https://example.com/logo.png\"><div style=\"width:400px;height:20px\">Wide</div>");
    expect(seen[0]!.problems).toEqual(expect.arrayContaining([
      { kind: "script", text: "Uncaught ReferenceError: notThere is not defined (line 3)" },
      { kind: "blocked", text: "https://example.com/logo.png (img-src)" },
    ]));
    expect(seen.map(({ tooWide }) => tooWide.map(({ what }) => what))).toEqual([[], ["<div> “Wide”"]]);
    const fine = await lookAt("<style>body{overflow-x:hidden}</style><p>Fine</p><div style=\"position:absolute;left:0;width:900px;height:5px;background:red\"></div>");
    expect(fine.seen.map(({ tooWide }) => tooWide)).toEqual([[], []]);
    const tip = await lookAt("<p>Fine</p><div style=\"position:absolute;visibility:hidden;width:900px\">Tip</div>");
    expect(tip.seen.map(({ tooWide }) => tooWide.map(({ what }) => what))).toEqual([["something in it"], ["something in it"]]);
  }, 60_000);

  it("names a control that the chat's full-screen button would cover", async () => {
    const { seen } = await lookAt("<style>main{display:flex;justify-content:space-between}</style><main><button>Back</button><button>Menu</button></main>");
    expect(seen.map(({ underFullScreen }) => underFullScreen)).toEqual(["<button> “Menu”", "<button> “Menu”"]);
    expect((await lookAt("<button>Back</button><button style=\"float:right;margin-top:60px\">Menu</button>")).seen.map(({ underFullScreen }) => underFullScreen)).toEqual(["", ""]);
  }, 60_000);

  it("names words that the full-screen button would cover on the phone, and only when letters are under it", async () => {
    const covered = async (page: string) => (await lookAt(page)).seen.map(({ wordsUnderFullScreen }) => wordsUnderFullScreen);
    expect(await covered("<h1 style=\"text-align:right\">Harvest by month</h1>")).toEqual(["", "Harvest by month"]);
    for (const fine of [
      "<h1>Harvest</h1><p>A long line of words below the heading that wraps on the phone.</p>",
      "<h1 style=\"text-align:right;padding-right:48px\">Harvest by month</h1>",
      "<h1 style=\"width:200px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis\">The harvest of the four garden beds this year</h1>",
      "<div style=\"height:120px;background:#0a7a3c\"></div><p>Below</p>",
      "<div style=\"height:120px\"><span style=\"position:absolute;right:40px;top:0;font:9px/9px sans-serif\">1</span></div>",
      "<p style=\"visibility:hidden\">Words nobody sees, long enough to reach the corner of a phone</p>",
    ]) expect(await covered(fine)).toEqual(["", ""]);
  }, 60_000);

  it("rounds the corners only of a page with its own background, as the chat does", async () => {
    expect(colorAt((await lookAt("<style>body{background:#0a7a3c}</style><div style=\"height:200px\"></div>")).picture, 17, 17)).toBe("#121212");
    expect(colorAt((await lookAt("<div style=\"height:200px\"><div style=\"width:60px;height:60px;background:#0a7a3c\"></div>text</div>")).picture, 17, 17)).toBe("#0a7a3c");
  }, 60_000);

  it("leaves the corners of a see-through drawing alone and rounds one that is painted to its edges", async () => {
    const svg = (size: number) => `<svg style="display:block;width:100%" viewBox="0 0 100 60"><rect width="${size}" height="${size}" fill="#0a7a3c"/></svg>`;
    const canvas = (size: number) => `<canvas width=300 height=200 style="display:block;width:100%"></canvas><script>const pen=document.querySelector("canvas").getContext("2d");requestAnimationFrame(()=>{pen.fillStyle="#0a7a3c";pen.fillRect(0,0,${size},${size})})</script>`;
    const corners = [];
    for (const page of [svg(30), svg(100), canvas(60), canvas(300)]) corners.push(colorAt((await lookAt(page)).picture, 17, 17));
    expect(corners).toEqual(["#0a7a3c", "#121212", "#0a7a3c", "#121212"]);
  }, 60_000);

  it("measures a page whose height goes with its width without a scroll bar taking some of it", async () => {
    const { seen } = await lookAt("<svg viewBox=\"0 0 100 200\" style=\"display:block;width:100%\"></svg><p style=\"margin:0;height:30px\">Below</p>");
    expect(seen.map(({ height }) => height)).toEqual([560 * 2 + 30, 328 * 2 + 30]);
  }, 60_000);

  it("counts what hangs out below the page, and not what the page itself cuts off", async () => {
    const card = "<div style=\"position:relative;height:120px\"><div style=\"position:absolute;top:100px;width:90px;height:60px\">Tag</div></div>";
    const loose = "<p>First</p><div style=\"position:absolute;top:60px;width:90px;height:140px\">Loose</div>";
    const heights = [];
    for (const page of [card, loose, `<style>body{overflow:hidden}</style>${card}`]) heights.push((await lookAt(page)).seen.map(({ height }) => height));
    expect(heights).toEqual([[160, 160], [200, 200], [120, 120]]);
  }, 60_000);

  it("ends where the page's content ends, also with a style before it and a script after it", async () => {
    const { seen } = await lookAt("<style>div{height:100px}</style><h1 style=\"height:50px\">Prices</h1><div></div><p style=\"height:20px\">Net</p><script>1</script>");
    expect(seen.map(({ height }) => height)).toEqual(seen.map(() => seen[0]!.height));
    expect(colorAt((await lookAt("<style>h1{height:50px;background:#0a7a3c}</style><h1>.</h1><script>1</script>")).picture, 300, 17)).toBe("#0a7a3c");
  }, 60_000);

  it("says when a page's height follows the window's", async () => {
    expect((await lookAt("<div style=\"min-height:100vh\">Tall</div>")).seen.map(({ followsWindow }) => followsWindow)).toEqual([true, true]);
    expect((await lookAt("<div style=\"height:900px\">Long</div>")).seen.map(({ followsWindow }) => followsWindow)).toEqual([false, false]);
  }, 60_000);

  it("comes to rest: a page is as tall as its content, and one that follows its frame stops at one height", async () => {
    const heights: Array<Array<[number, boolean]>> = [];
    for (const page of [
      "<style>body{margin:0}</style><div style=\"height:6000px\">Tall</div>",
      "<div style=\"height:100vh\">Window</div><p>Below</p>",
      "<div style=\"height:200vh\">Two windows</div>",
      "<style>body{margin:0}</style><div style=\"height:50vh\">Half</div><div style=\"height:100px\">Rest</div>",
      "<style>body{margin:0}div{height:200px;animation:grow .3s linear both}@keyframes grow{to{height:900px}}</style><div>Opens</div>",
      "<style>body{margin:0}div{height:150px}</style><script>for(let i=0;i<8;i++)setTimeout(()=>document.body.append(document.createElement('div')),i*60)</script>",
    ]) heights.push((await lookAt(page)).seen.map(({ height, followsWindow }) => [height, followsWindow]));
    const [tall, below, double, share, slow, gallery] = heights;
    expect(tall).toEqual([[6_000, false], [6_000, false]]);
    expect([below, double]).toEqual([[[560, true], [560, true]], [[560, true], [560, true]]]);
    expect(share!.every(([height]) => Number(height) >= 198 && Number(height) <= 420)).toBe(true);
    expect([slow, gallery]).toEqual([[[900, false], [900, false]], [[1_200, false], [1_200, false]]]);
  }, 60_000);

  it("comes back from a script that never ends", async () => {
    const started = Date.now();
    expect((await lookAt("<p>Before</p><script>for (;;) {}</script>")).seen[0]).toMatchObject({ stillLoading: true });
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 60_000);
});

describe.skipIf(!enabled)("a bot checking a page", () => {
  let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
  beforeAll(async () => {
    fixture = await launchVerificationServer({ ...process.env, AGENT_BROWSER_EXECUTABLE_PATH: CHROME_PATH }, undefined, undefined, undefined, { scripted: true });
  }, 90_000);
  afterAll(() => fixture?.close());

  it("sees a folder page with its files' work before the person sees any page", async () => {
    const cli = (...args: string[]) => runControlTako(args, { env: { TAKO_URL: fixture.info.url } }) as Promise<any>;
    const bot = (await cli("new-bot", "--name", "Analyst")).bot;
    const site = join(fixture.info.dataDir, "workspaces", bot.id, "site");
    mkdirSync(site, { recursive: true });
    writeFileSync(join(site, "index.html"), "<!doctype html><body><script src=\"app.js\"></script></body>");
    writeFileSync(join(site, "app.js"), "document.body.insertAdjacentHTML('beforeend', '<div style=\"height:300px\"></div>'); console.error('from app.js');");
    const plan = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "show_html", arguments: { check: true, path: "site", title: "Site" } }], reply: "Checked." } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Make me a site.");
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "60")).status).toBe("settled");
    const { content } = readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)).at(-1).evidence.find((entry: any) => entry.step).response.result;
    expect(content[0].text).toContain("Chat: 560 px wide, dark, content 300 px high.");
    expect(content[0].text).toContain("console.error: from app.js");
    expect(content[1]).toMatchObject({ type: "image", mimeType: "image/png" });
    const { messages } = await (await fetch(`${fixture.info.url}/api/threads/${bot.activeTaskId}/messages`)).json() as any;
    expect(messages.filter((message: any) => message.kind === "app")).toEqual([]);
  }, 120_000);
});
