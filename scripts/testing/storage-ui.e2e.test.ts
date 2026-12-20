import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { runControlDusk } from "../control-dusk.ts";
import { agentBrowser, sessionEnv, UI_TOOLS_DIR, type UiHandle } from "./control-dusk-ui.ts";
import { openSettings, settled } from "./grok-nav.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = join(ROOT, "check-out");
const MB = 1024 * 1024;
const enabled = process.env.DUSK_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
if (!enabled) console.log("skipping storage UI: set DUSK_UI_E2E=1 to install the pinned browser");

function file(path: string, bytes: number): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, Buffer.alloc(bytes, 7));
}

(enabled ? it : it.skip)("shows each bot's files biggest first, cleans up one chat's folder and refuses the rest", async () => {
  let child: ChildProcess | undefined;
  let info: { ui: string; url: string; botId: string; dataDir: string; previewUrl: string } | undefined;
  try {
    let stdout = "", stderr = "";
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dusk.ts"), "ui", "launch"], {
      cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FAKE_CLAUDE_SCRIPT: JSON.stringify([{ text: "On it." }, { waitMs: 900_000 }, { text: "Done." }]) },
    });
    child.stdout!.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk) => { stderr += String(chunk); });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`UI launcher exited: ${stderr}`);
      try { info = JSON.parse(stdout); return Boolean(info?.ui); } catch { return false; }
    }, { timeout: 600_000, interval: 250 }).toBe(true);
    const handle = info!;
    const ui = (verb: string, ...args: string[]) => runControlDusk(["ui", verb, "--ui", handle.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const browser = JSON.parse(readFileSync(handle.ui, "utf8")) as UiHandle;
    const request = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${handle.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as Record<string, any> };
    };

    const pepper = handle.botId;
    const basilId = ((await runControlDusk(["new-bot", "--name", "Basil", "--url", handle.url])) as { bot: { id: string } }).bot.id;
    const bots = (await request("GET", "/api/bots")).body.bots as Array<{ id: string; threadId: string }>;
    const basil = bots.find((bot) => bot.id === basilId)!;
    const pepperMain = bots.find((bot) => bot.id === pepper)!.threadId;
    const newChat = async (title: string) => ((await request("POST", `/api/bots/${pepper}/tasks`, { title })).body.task as { threadId: string }).threadId;
    const port = await newChat("Port the billing service to Rust");
    const compare = await newChat("Compare three scraping libraries");
    const digest = await newChat("Weekly repo digest");
    const changelog = await newChat("Tidy the changelog");

    const chats = join(handle.dataDir, "task-workspaces"), own = join(handle.dataDir, "workspaces");
    file(join(chats, pepper, port, "billing-service", "app.bin"), 24 * MB);
    file(join(chats, pepper, port, "billing-rs", "target.bin"), 12 * MB);
    file(join(chats, pepper, port, "node_modules", "pkg.bin"), 3 * MB);
    for (const n of [1, 2, 3, 4]) file(join(chats, pepper, port, `notes-${n}.md`), MB / 4);
    file(join(chats, pepper, compare, "results.bin"), 8 * MB);
    file(join(chats, pepper, pepperMain, "scratchpad.bin"), 2 * MB);
    file(join(chats, pepper, digest, "digest.bin"), MB);
    file(join(chats, pepper, changelog, "changelog.bin"), MB);
    file(join(own, pepper, "notes.bin"), 3 * MB);
    file(join(chats, basil.id, basil.threadId, "report.bin"), 6 * MB);
    file(join(chats, basil.id, "chat-that-was-deleted", "leftover.bin"), 5 * MB);
    const room = await request("POST", "/api/groups", { name: "Launch", memberIds: [pepper, basilId] });
    expect(room.status).toBe(201);
    expect((await request("PATCH", `/api/groups/${room.body.group.id}/setup`, { action: "complete", cwd: join(chats, pepper, digest), bulletin: "" })).status).toBe(200);
    const outside = join(handle.dataDir, "not-a-chat-folder");
    file(join(outside, "keep.bin"), MB);
    symlinkSync(outside, join(chats, pepper, "linked-elsewhere"), "junction");

    await ui("type", "--name", "Message Pepper", "--text", "Keep working on this for a while");
    await ui("press", "--keys", "Enter");
    await expect.poll(async () => (await request("GET", "/api/bots")).body.bots.some((bot: { id: string; busy?: boolean; tasks?: Array<{ busy?: boolean }> }) => bot.id === pepper && (bot.busy === true || bot.tasks?.some((task) => task.busy) === true)), { timeout: 60_000 }).toBe(true);
    const scratchRoots = join(handle.dataDir, "tmp", "takodachi-scratch");
    const turnScratchFolder = () => (existsSync(scratchRoots) ? readdirSync(scratchRoots) : []).map((root) => join(scratchRoots, root, pepper, pepperMain)).find(existsSync);
    await expect.poll(turnScratchFolder, { timeout: 60_000 }).toBeTruthy();
    file(join(turnScratchFolder()!, "probe.bin"), 4 * MB);

    await agentBrowser(browser.binary, sessionEnv(browser), ["set", "viewport", "1440", "900"]);
    await expect.poll(() => evaluate("innerWidth")).toBe(1440);

    const holdListing = `(() => {
      const real = window.fetch.bind(window);
      window.fetch = (input, init) => String(input).endsWith('/api/storage/bot-files') && !window.storageListingReleased
        ? new Promise((resolve) => { window.releaseStorageListing = () => { window.storageListingReleased = true; resolve(real(input, init)); }; })
        : real(input, init);
      return true;
    })()`;
    const page = () => evaluate(`(() => {
      const words = (node) => node.innerText.replace(/\\s+/g, ' ').trim();
      return {
        total: document.querySelector('[data-storage-total]')?.textContent ?? null,
        bots: [...document.querySelectorAll('[data-storage-bot] > button')].map(words),
        chats: [...document.querySelectorAll('[data-storage-chat]')].map(words),
        own: [...document.querySelectorAll('[data-storage-own]')].map(words),
        more: [...document.querySelectorAll('[data-storage-more]')].map(words),
        alerts: [...document.querySelectorAll('[data-settings-sheet] [role=alert]')].map(words),
        measuring: [...document.querySelectorAll('[data-storage-size]')].some((size) => size.textContent === 'Measuring…'),
      };
    })()`) as Promise<{ total: string | null; bots: string[]; chats: string[]; own: string[]; more: string[]; alerts: string[]; measuring: boolean }>;
    const measured = async () => {
      await expect.poll(async () => { const now = await page(); return now.total !== null && !now.measuring; }, { timeout: 60_000 }).toBe(true);
      await settled(ui);
      return page();
    };
    const shot = (name: string) => ui("screenshot", "--out", join(OUT, `${name}.png`));
    const openBot = (botId: string) => evaluate(`document.querySelector('[data-storage-bot="${botId}"] > button[aria-expanded=false]')?.click(); true`);
    const askCleanUp = async (chatId: string) => {
      await evaluate(`document.querySelector('[data-storage-chat="${chatId}"] button').click(); true`);
      await expect.poll(() => evaluate("Boolean(document.querySelector('[role=alertdialog]'))"), { timeout: 10_000 }).toBe(true);
      await settled(ui);
      return evaluate("document.querySelector('[role=alertdialog]').innerText.replace(/\\s+/g, ' ').trim()") as Promise<string>;
    };
    const confirmDelete = async () => {
      await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find((button) => button.textContent.trim().startsWith('Delete')).click(); true");
      await expect.poll(() => evaluate("Boolean(document.querySelector('[role=alertdialog]'))"), { timeout: 10_000 }).toBe(false);
    };
    const seen: Record<string, unknown> = {};

    for (const skin of ["grok", "grok-dark"] as const) {
      const tag = skin === "grok" ? "light" : "dark";
      await evaluate(`localStorage.setItem('dusk-skin', '${skin}'); window.leavingForSkin = true; location.reload(); true`);
      await expect.poll(() => evaluate("window.leavingForSkin !== true && Boolean(document.querySelector('[data-sidebar]'))").catch(() => false), { timeout: 60_000 }).toBe(true);

      await evaluate(holdListing);
      await openSettings(ui, "Storage");
      await expect.poll(() => evaluate("[...document.querySelectorAll('[data-settings-sheet] [data-settings-block=storage] div')].some((row) => row.textContent === 'Measuring your bots’ files…' || row.textContent === \"Measuring your bots' files…\")"), { timeout: 15_000 }).toBe(true);
      await settled(ui);
      await shot(`storage-${tag}-1-loading`);
      await evaluate("window.releaseStorageListing(); true");

      await measured();
      await openBot(pepper);
      const opened = await measured();
      await shot(`storage-${tag}-2-bot-opened`);
      seen[`${tag}.opened`] = opened;

      const target = skin === "grok" ? { chatId: compare, size: "8 MB" } : { chatId: port, size: "40 MB" };
      if (skin === "grok") {
        expect(opened.bots.slice(0, 2)).toEqual([expect.stringMatching(/^Pepper 5[5-9] MB$/), expect.stringMatching(/^Basil 1[1-5] MB$/)]);
        expect(opened.chats.map((row) => row.replace(/ Last used .*? (?=\d)/, " | "))).toEqual([
          "Port the billing service to Rust | 40 MB Clean up", "Compare three scraping libraries | 8 MB Clean up", expect.stringMatching(/ 2 MB Clean up$/),
        ]);
        expect(opened.own).toEqual([expect.stringMatching(/^Pepper's own folder Notes, skills and files Pepper keeps [3-7] MB$/)]);
        expect(opened.more).toEqual(["Show 2 smaller chats 2 MB"]);
        expect(Number(opened.total!.replace(" MB", ""))).toBeGreaterThanOrEqual(66);
        expect(await evaluate("document.querySelector('[data-settings-sheet]').innerText.replace(/\\s+/g, ' ')")).toMatch(/Scratch files .*? 4 MB/);
      }

      const dialog = await askCleanUp(target.chatId);
      await shot(`storage-${tag}-3-confirm`);
      seen[`${tag}.confirm`] = dialog;
      expect(dialog).toContain(`Delete ${target.size} of work files?`);
      expect(dialog).toContain("This can't be undone.");
      expect(dialog).toContain("The chat, its messages and what Pepper remembers stay.");
      if (skin === "grok-dark") expect(dialog).toContain("What goes billing-service/ 24 MB billing-rs/ 12 MB node_modules/ 3 MB 4 other files 1 MB");
      expect(await evaluate("document.activeElement?.textContent")).toBe("Cancel");
      await confirmDelete();
      await expect.poll(() => existsSync(join(chats, pepper, target.chatId)), { timeout: 30_000 }).toBe(false);
      await expect.poll(() => evaluate(`Boolean(document.querySelector('[data-storage-chat="${target.chatId}"]'))`), { timeout: 30_000 }).toBe(false);
      const after = await measured();
      await shot(`storage-${tag}-4-after-clean-up`);
      seen[`${tag}.after`] = after;
      expect(after.bots.slice(0, 2)).toEqual(skin === "grok"
        ? [expect.stringMatching(/^Pepper (4[7-9]|5[01]) MB$/), expect.stringMatching(/^Basil 1[1-5] MB$/)]
        : [expect.stringMatching(/^Basil 1[1-5] MB$/), expect.stringMatching(/^Pepper ([7-9]|1[01]) MB$/)]);
      expect(await evaluate("document.querySelector('[data-storage-status]')?.textContent")).toBe(`Deleted ${target.size} of work files.`);
      if (skin === "grok-dark") expect(after.chats).toContain("Weekly repo digest A room works in this folder 1 MB");

      await askCleanUp(pepperMain);
      await confirmDelete();
      await expect.poll(async () => (await page()).alerts, { timeout: 30_000 }).toContain("Pepper is working in this chat. Try again when it's done.");
      await settled(ui);
      await shot(`storage-${tag}-5-refused-while-working`);
      expect(existsSync(join(chats, pepper, pepperMain, "scratchpad.bin"))).toBe(true);
    }

    const listing = (await request("GET", "/api/storage/bot-files")).body;
    seen.listing = listing;
    expect(listing.scratchBytes).toBeGreaterThanOrEqual(4 * MB);
    expect(listing.scratchBytes).toBeLessThan(4 * MB + MB / 4);
    const basilChats = listing.bots.find((bot: { botId: string }) => bot.botId === basil.id).chats as Array<{ chatId: string; title?: string }>;
    expect(basilChats.map((chat) => [chat.chatId, typeof chat.title])).toEqual([[basil.threadId, "string"], ["chat-that-was-deleted", "undefined"]]);

    const refusals = {
      working: await request("DELETE", `/api/storage/bot-files/${pepper}/${pepperMain}`),
      linked: await request("DELETE", `/api/storage/bot-files/${pepper}/linked-elsewhere`),
      room: await request("DELETE", `/api/storage/bot-files/${pepper}/${digest}`),
      missing: await request("DELETE", `/api/storage/bot-files/${pepper}/no-such-chat`),
      dots: await request("DELETE", `/api/storage/bot-files/${pepper}/%2E%2E`),
      ownFolder: await request("DELETE", `/api/storage/bot-files/..%2Fworkspaces/${pepper}`),
      deeper: await request("DELETE", `/api/storage/bot-files/${pepper}/${digest}/digest.bin`),
    };
    seen.refusals = refusals;
    expect(refusals.working).toMatchObject({ status: 409, body: { code: "working" } });
    expect(refusals.linked).toMatchObject({ status: 409, body: { code: "linked" } });
    expect(refusals.room).toMatchObject({ status: 409, body: { code: "room" } });
    expect(refusals.missing).toMatchObject({ status: 404, body: { code: "missing" } });
    for (const refused of [refusals.dots, refusals.ownFolder, refusals.deeper]) expect(refused.status).toBeGreaterThanOrEqual(400);
    for (const kept of [join(chats, pepper, pepperMain, "scratchpad.bin"), join(outside, "keep.bin"), join(chats, pepper, digest, "digest.bin"), join(own, pepper, "notes.bin"), join(handle.dataDir, "bots.json")]) {
      expect(existsSync(kept), kept).toBe(true);
    }

    const orphan = await request("DELETE", `/api/storage/bot-files/${basil.id}/chat-that-was-deleted`);
    seen.orphan = orphan;
    expect(orphan.status).toBe(200);
    expect(orphan.body.freedBytes).toBeGreaterThanOrEqual(5 * MB);
    expect(existsSync(join(chats, basil.id, "chat-that-was-deleted"))).toBe(false);
    expect(existsSync(join(chats, basil.id, basil.threadId, "report.bin"))).toBe(true);

    const basilFolder = join(chats, basil.id, basil.threadId);
    expect((await request("DELETE", `/api/storage/bot-files/${basil.id}/${basil.threadId}`)).status).toBe(200);
    expect(existsSync(basilFolder)).toBe(false);
    const nextMessage = await request("POST", `/api/bots/${basil.id}/messages`, { threadId: basil.threadId, text: "Carry on from where you were" });
    seen.messageAfterCleanUp = nextMessage.status;
    expect(nextMessage.status).toBeLessThan(300);
    await expect.poll(() => existsSync(basilFolder), { timeout: 60_000 }).toBe(true);
    seen.folderAfterNextMessage = readdirSync(basilFolder);

    const chatsAfter = (await request("GET", `/api/threads/${compare}/messages`)).status;
    seen.cleanedChatStillOpens = chatsAfter;
    expect(chatsAfter).toBe(200);
    const consoleResult = await ui("console");
    seen.consoleErrors = (consoleResult.messages ?? []).filter((row: { type?: string }) => row.type === "error");
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, "storage-run.json"), JSON.stringify(seen, null, 2));
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 });
  }
}, 900_000);
