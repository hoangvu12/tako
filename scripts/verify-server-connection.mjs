// Real Settings component + production preload, offline IPC responses only.
// Run: node scripts/verify-server-connection.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const fixtureFlag = "--tako-server-connection-fixture";

if (process.versions.electron && process.argv.includes(fixtureFlag)) {
  const { app, BrowserWindow, ipcMain, Menu, session } = await import("electron");
  const { withActive, workspaceSummary, workspaceMenuTemplate } = createRequire(import.meta.url)("../apps/desktop/environments.cjs");
  const [url, output, serverUrl] = process.argv.slice(process.argv.indexOf(fixtureFlag) + 1);
  app.setPath("userData", join(output, "user-data"));
  app.setPath("sessionData", join(output, "user-data"));
  app.commandLine.appendSwitch("disable-background-networking");
  app.on("window-all-closed", () => {});
  const calls = [];
  let saved = { activeId: "local", environments: [{ id: "cloud", name: "My cloud team", origin: "https://bots.fixture.example" }] };
  let menuChoice = "workspace-connect";
  ipcMain.handle("companion:state", () => ({ running: false, enabled: false, devices: [], bind: null, publicUrl: null }));
  ipcMain.handle("desktop:capabilities", () => createRequire(import.meta.url)("../apps/desktop/capabilities.cjs").desktopCapabilities({ platform: process.platform }));
  const chooseWorkspace = (id) => { calls.push({ kind: "switch", id }); saved = withActive(saved, id); };
  ipcMain.handle("workspaces:state", () => workspaceSummary(saved));
  ipcMain.handle("workspaces:menu", (event) => {
    const menu = Menu.buildFromTemplate(workspaceMenuTemplate(saved, {
      onSwitch: chooseWorkspace,
      onConnect: () => event.sender.send("workspaces:open-settings"),
      onForget: () => {},
    }));
    // Select the production native MenuItem; no fixture-only renderer dropdown.
    menu.getMenuItemById(menuChoice).click();
  });
  // Electron 43 leaves a sendSync with no listener unanswered, which freezes the page.
  for (const channel of ["desktop-language:read", "workspaces:switch-arrived", "workspaces:switch-look-take"]) ipcMain.on(channel, (event) => { event.returnValue = null; });
  ipcMain.handle("workspaces:look", () => null);
  ipcMain.handle("rail:draws-frame", () => false);
  ipcMain.handle("workspaces:places", () => ({ places: [], add: { cloud: false, link: false, address: false, organization: false } }));

  app.whenReady().then(async () => {
    const blockedRequests = [];
    session.defaultSession.webRequest.onBeforeRequest((request, callback) => {
      const target = new URL(request.url);
      const allowed = target.host === new URL(url).host || target.origin === serverUrl;
      if (!allowed) blockedRequests.push(target.origin);
      callback({ cancel: !allowed });
    });
    const open = async (local) => {
      const win = new BrowserWindow({
        show: false, width: 780, height: 800,
        webPreferences: {
          preload: join(root, "apps/desktop/preload.cjs"), contextIsolation: true,
          sandbox: true, nodeIntegration: false,
          additionalArguments: [`--tako-local-origin=${local ? new URL(url).origin : "https://remote-fixture.invalid"}`],
        },
      });
      win.webContents.on("console-message", (event) => { if (event.level === "error") console.error(event.message, event.sourceId, event.lineNumber); });
      await win.loadURL(url);
      return win;
    };
    const win = await open(true);
    const evaluate = (code) => win.webContents.executeJavaScript(code);
    const until = async (check, description) => {
      for (let attempt = 0; attempt < 300; attempt++) {
        if (await check()) return;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      writeFileSync(join(output, "failure.png"), (await win.webContents.capturePage()).toPNG());
      console.error(await evaluate("document.body.innerText"));
      throw new Error(`Timed out: ${description}`);
    };
    const switcher = "document.querySelector('[aria-label^=\"Switch server:\"]')";
    await until(() => evaluate(`Boolean(${switcher})`), "server switcher rendered");
    await evaluate("void window.takoDesktop.environments.onOpenSettings(() => { document.body.dataset.settingsRequested = 'yes'; })");
    await evaluate(`${switcher}.click()`);
    await until(() => evaluate("document.body.dataset.settingsRequested === 'yes'"), "native connect item requested Settings");
    assert.equal(saved.activeId, "local", "opening connection settings did not select a server");
    for (const id of ["cloud", "local"]) {
      menuChoice = `workspace-${id}`;
      await until(() => evaluate(`${switcher}.getAttribute('aria-expanded') === 'false'`), "switcher ready again");
      await evaluate(`${switcher}.click()`);
      await until(() => saved.activeId === id, `native menu switched to ${id}`);
    }

    // Real app shell, Settings navigation and onboarding against a disposable
    // fake-engine server. Opening the page must not require local AI setup.
    // Connecting a server opens the guided setup; only sharing this computer with one lands on Settings.
    const serversSettings = `document.querySelector('[role=dialog] [data-settings-block="remote"]')`;
    win.setSize(1180, 850);
    await win.loadURL(`${url}?app=1&desktop-settings=workspaces&share-computer=1`);
    await until(() => evaluate(`Boolean(${serversSettings})`), "app opens top-level workspace Settings");
    assert.equal(await evaluate("location.search.includes('desktop-settings')"), false, "Settings deep link consumed");
    writeFileSync(join(output, "workspace-settings-in-app.png"), (await win.webContents.capturePage()).toPNG());
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await until(() => evaluate(`!${serversSettings}`), "Settings closes normally");
    win.webContents.send("workspaces:open-settings");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(await evaluate(`!${serversSettings}`), true, "connecting a server does not open Settings");
    win.webContents.send("workspaces:open-settings", "fixture-computer");
    await until(() => evaluate(`Boolean(${serversSettings})`), "native share request reopens workspace Settings");

    const remote = await open(false);
    assert.deepEqual(await remote.webContents.executeJavaScript("({ server: typeof window.takoDesktop?.environments, node: typeof window.require, switcher: ['state', 'menu'].every((name) => typeof window.takoDesktop?.workspaces?.[name] === 'function') })"),
      { server: "undefined", node: "undefined", switcher: true });
    assert.deepEqual(blockedRequests, [], "unexpected external request attempted");
    // Exercise Chromium's actual HttpOnly cookie jar and main-process fetch.
    // The server is the isolated fake-engine fixture, never the user's app.
    const opened = await fetch(`${serverUrl}/api/auth/pairing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: "Electron fixture", scopes: ["client"] }) }).then(response => response.json());
    const paired = await session.defaultSession.fetch(`${serverUrl}/api/auth/pair`, { method: "POST", credentials: "include", headers: { "content-type": "application/json", origin: serverUrl }, body: JSON.stringify({ code: opened.code, cookie: true }) });
    assert.equal(paired.status, 200);
    const receipt = { passed: true, renderer: ["DesktopWorkspaceSwitcher"], preload: "apps/desktop/preload.cjs", calls,
      checks: ["remote-safe bridge", "native connect menu item requests Settings", "native menu switches local/cloud", "real app Settings deep link", "connect request opens no Settings", "native share request opens Settings"],
      limitation: "UI IPC replaces native dialogs, workspace persistence and navigation. No public DNS/TLS tested." };
    writeFileSync(join(output, "receipt.json"), `${JSON.stringify(receipt, null, 2)}\n`);
    console.log(JSON.stringify(receipt));
    app.exit(0);
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });
} else {
  const { createServer } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const { launchVerificationServer } = await import("./control-tako.ts");
  const fixture = await launchVerificationServer();
  const output = mkdtempSync(join(tmpdir(), "tako-server-connection-"));
  for (const dir of ["home", "user-data"]) mkdirSync(join(output, dir));
  const ui = await createServer({
    // its own deps cache: the developer's running dev server keeps node_modules/.vite
    cacheDir: `${root}/.tako-scratch/vite-server-connection`,
    configFile: false, root: join(root, "apps", "web"), resolve: { alias: { "@": join(root, "apps", "web", "src") } },
    server: { host: "127.0.0.1", port: 0, proxy: { "/api": { target: fixture.info.url } } },
    plugins: [react(), tailwindcss(), {
      name: "server-connection-fixture",
      resolveId(id) { if (id === "virtual:server-connection") return `\0${id}`; },
      load(id) {
        if (id === "\0virtual:server-connection") return `import React from 'react'; import { createRoot } from 'react-dom/client'; import { setLocale } from '/src/lib/i18n.ts'; import { StoreProvider } from '/src/state/store.tsx'; import { DesktopWorkspaceSwitcher } from '/src/components/DesktopWorkspaceSwitcher.tsx'; import '/src/styles.css'; setLocale('en'); localStorage.setItem('tako-analytics-opt-out', '1'); const root = createRoot(document.getElementById('root')); if (location.search.includes('app=1')) { document.body.classList.remove('p-4'); import('/src/App.tsx').then(({default: App}) => root.render(React.createElement(App))); } else root.render(React.createElement(StoreProvider, null, React.createElement(DesktopWorkspaceSwitcher)));`;
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.split("?")[0] !== "/__server-connection.html") return next();
          void server.transformIndexHtml(req.url, '<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Isolated server connection verification</title></head><body class="bg-app p-4"><div id="root"></div><script type="module" src="/@id/virtual:server-connection"></script></body></html>')
            .then((html) => { res.setHeader("content-type", "text/html"); res.end(html); }).catch(next);
        });
      },
    }],
  });
  try {
    await ui.listen();
    const url = `${ui.resolvedUrls.local[0]}__server-connection.html`;
    console.log(JSON.stringify({ previewUrl: url, evidence: output }));
    const electron = createRequire(import.meta.url)("electron");
    const child = spawn(electron, [fileURLToPath(import.meta.url), fixtureFlag, url, output, fixture.info.url], {
      env: { PATH: process.env.PATH, HOME: join(output, "home"), XDG_CONFIG_HOME: join(output, "home"),
        TMPDIR: output, TEMP: output, TMP: output, DISPLAY: process.env.DISPLAY, SystemRoot: process.env.SystemRoot },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => {
      appendFileSync(join(output, "electron.log"), data);
      process.stdout.write(data);
    });
    const stop = () => child.kill("SIGTERM");
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    const timeout = setTimeout(stop, 180_000);
    const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); })
      .finally(() => { clearTimeout(timeout); process.off("SIGINT", stop); process.off("SIGTERM", stop); });
    assert.equal(code, 0, `Electron smoke failed; inspect ${join(output, "electron.log")}`);
    assert.equal(JSON.parse(readFileSync(join(output, "receipt.json"), "utf8")).passed, true, "Electron smoke ended without its receipt");
  } finally {
    await ui.close();
    await fixture.close();
    for (const dir of ["home", "user-data", "native-profile", "shared-folder"]) rmSync(join(output, dir), { recursive: true, force: true });
  }
}
