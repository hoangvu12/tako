// contextIsolation stays on: the renderer sees only window.takoDesktop, never Node or ipcRenderer.
const { contextBridge, ipcRenderer, webFrame, webUtils } = require("electron");

// Sandboxed preloads get Electron's restricted `require`, which cannot load sibling CommonJS files.

let pendingPackageInstallUrl = null;
const packageInstallListeners = new Set();
ipcRenderer.on("package:install", (_event, url) => {
  if (typeof url !== "string") return;
  pendingPackageInstallUrl = url;
  for (const listener of packageInstallListeners) listener(url);
});

/** Holds the channel's newest value until the page listens. */
function heldUntilHeard(channel, accepts = () => true) {
  let pending = null;
  const listeners = new Set();
  ipcRenderer.on(channel, (_event, value) => {
    if (!accepts(value)) return;
    if (!listeners.size) pending = value;
    for (const listener of listeners) listener(value);
  });
  return (cb) => {
    listeners.add(cb);
    if (pending) {
      const value = pending;
      pending = null;
      cb(value);
    }
    return () => listeners.delete(cb);
  };
}
const onChatLink = heldUntilHeard("chat:open", (link) => typeof link === "string");
const onNotificationOpen = heldUntilHeard("desktop-notifications:open");

function unreadBadgePng(count) {
  if (!Number.isFinite(count) || count < 1 || typeof document === "undefined") return null;
  const whole = Math.trunc(count);
  const label = whole > 9 ? "9+" : String(whole);
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f23f43";
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${label.length > 1 ? 17 : 22}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const ink = ctx.measureText(label);
  ctx.fillText(label, size / 2, size / 2 + (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2);
  return canvas.toDataURL("image/png");
}

const appSettingsListeners = new Set();
ipcRenderer.on("app:open-settings", () => {
  for (const listener of appSettingsListeners) listener();
});

// The full bridge goes only to the local server's UI; a remote page gets the safe subset, and main enforces the same rule.
const currentLocalOrigin = process.argv.includes("--tako-current-local-origin=1");
const localOrigin = currentLocalOrigin ? (() => {
  try {
    const origin = ipcRenderer.sendSync("desktop:local-origin");
    return typeof origin === "string" && origin ? origin : null;
  } catch { return null; }
})() : process.argv.find((arg) => arg.startsWith("--tako-local-origin="))?.slice("--tako-local-origin=".length) ?? null;
const isLocalPage = (!currentLocalOrigin && !localOrigin) || (localOrigin !== null && location.origin === localOrigin);

// The sheet's page (/rail) keeps its size whatever the zoom of this app's page: Chromium gives every page of a host the
// same zoom, so it takes it back out.
function railKeepsItsSize() {
  if (!isLocalPage || location.pathname !== "/rail" || typeof document === "undefined" || !document.documentElement) return;
  const zoom = Number(webFrame?.getZoomFactor?.()) || 1;
  document.documentElement.style.zoom = zoom === 1 ? "" : String(Math.round((1 / zoom) * 10000) / 10000);
}
if (typeof window !== "undefined") {
  for (const type of ["resize", "DOMContentLoaded"]) window.addEventListener(type, railKeepsItsSize);
}
const REMOTE_SAFE = new Set(["platform", "app", "getCapabilities", "applySkin", "setUnreadCount", "permStatus", "workspaces", "rail", "desktopNotices", "desktopNotifications", "desktopLanguage", "windowControls", "onOpenAppSettings", "ambient", "point", "desktopBots", "requireUserPresence", "trail"]);
const PLACE_PAGE = ["appUpdate", "vaultCopy", "callActive", "speechStart", "speechStop", "speechFinish", "onSpeechTranscript", "onSpeechEnd", "onSpeechLevel", "voiceInput", "spellingKnows"];
function placePage() {
  try { return ipcRenderer.sendSync("place:page") === true; } catch { return false; }
}
function savedLanguageChoice() {
  try { const saved = ipcRenderer.sendSync("desktop-language:read"); return typeof saved === "string" ? saved : null; } catch { return null; }
}
let languageChoice;
const languageListeners = new Set();
ipcRenderer.on("desktop-language:changed", (_event, language) => {
  if (typeof language !== "string") return;
  languageChoice = language;
  for (const listener of languageListeners) listener(language);
});
const onPlacePage = !isLocalPage && placePage();
const remoteKeys = isLocalPage ? REMOTE_SAFE : new Set([...REMOTE_SAFE, ...(onPlacePage ? PLACE_PAGE : [])]);


// main passes app.getVersion(): a server's page carries that server's version, so About asks this for the app's own.
const appVersion = (process.argv.find((arg) => arg.startsWith("--tako-app-version="))?.slice("--tako-app-version=".length) ?? "").slice(0, 64);

/** ipcRenderer wraps a main-process throw in "Error invoking remote method"; the page shows the text verbatim. */
function invokeWithPlainError(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args).catch((error) => {
    const message = String(error?.message ?? error);
    throw new Error(message.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, ""));
  });
}

const subscribe = (channel, read = (value) => value) => (cb) => {
  const handler = (_event, value) => cb(read(value));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

/** A server's page may do this only from the person's click. */
const fromClick = (refusal, run) => isLocalPage || navigator.userActivation?.isActive === true ? run() : Promise.reject(new Error(refusal));

const bridge = {
  platform: process.platform,
  /** This app's version, and whether this page is this app's own (served by this computer, not a server from the Server menu). */
  app: { version: appVersion, ownPage: isLocalPage },
  // Safe on a cloud page: the person chooses in a native menu, or a circle of the rail main listed (only for this app's
  // page and a hosted Cloud's, never addresses), and only from their click; no saved-list reads, host files or secrets.
  workspaces: {
    state: () => ipcRenderer.invoke("workspaces:state"),
    menu: () => ipcRenderer.invoke("workspaces:menu"),
    // line, makeHome: stubs for pages of a server on an older release.
    line: () => Promise.resolve(null),
    places: () => ipcRenderer.invoke("workspaces:places"),
    open: (id) => fromClick("Choose a place to open it.", () => ipcRenderer.invoke("workspaces:open", String(id))),
    add: (choice, link) => fromClick("Choose what to add.", () => ipcRenderer.invoke("workspaces:add", String(choice), ...(typeof link === "string" ? [link] : []))),
    // The colour of the place this page is (never another's): read, and changed only from the person's click.
    look: () => ipcRenderer.invoke("workspaces:look"),
    color: (swatch) => fromClick("Choose a color.", () => ipcRenderer.invoke("workspaces:color", swatch === null ? null : String(swatch))),
    // The colour of a place the window's rail lists, from a click on the rail's own page (main refuses any other page).
    recolor: (id, swatch) => fromClick("Choose a color.", () => ipcRenderer.invoke("workspaces:recolor", String(id), swatch === null ? null : String(swatch))),
    // Remove from list, for a Cloud the window's rail lists as removable, from a click on the rail's own page (main refuses any other page).
    remove: (id) => fromClick("Choose Remove from list.", () => ipcRenderer.invoke("workspaces:remove", String(id))),
    makeHome: () => Promise.reject(new Error("Moving every bot to a server at once is no longer available.")),
    onChanged: subscribe("workspaces:changed", () => undefined),
    onSwitching: subscribe("workspaces:switching", (on) => on === true),
    handLook: (look) => ipcRenderer.send("workspaces:switch-look", look),
    takeLook: () => { try { return ipcRenderer.sendSync("workspaces:switch-look-take") ?? null; } catch { return null; } },
    arrived: () => { try { return ipcRenderer.sendSync("workspaces:switch-arrived") === true; } catch { return false; } },
  },
  // The sheet's page (this app's /rail, over the window while the accounts sheet is open) asks for the keyboard and hears
  // the skin of the page under it.
  // `state`, `drawsFrame`, `setHidden`, `onState` and `onFramed` are stubs for pages of older releases:
  // there is never a rail to hide, and the window has no frame to draw.
  rail: {
    state: () => Promise.resolve({ available: false, hidden: false }),
    drawsFrame: () => Promise.resolve(),
    setHidden: () => Promise.resolve({ available: false, hidden: false }),
    onState: () => () => {},
    ...(isLocalPage ? {
      expand: (on) => ipcRenderer.invoke("rail:expand", on === true),
      onSkin: subscribe("rail:skin", String),
      onFramed: () => () => {},
    } : {}),
  },
  // The notch island and the bot dock (apps/desktop/ambient-main.mjs): whichever place the window shows sums up its bots for
  // them and carries out their asks; a server's page changes the choices only from the person's click.
  ambient: {
    prefs: () => ipcRenderer.invoke("ambient:prefs"),
    set: (change) => fromClick("Choose a setting to change it.", () => ipcRenderer.invoke("ambient:set", change && typeof change === "object" ? { ...change } : {})),
    wanted: () => ipcRenderer.invoke("ambient:wanted"),
    onWanted: subscribe("ambient:wanted", (wanted) => wanted === true),
    publish: (snapshot) => ipcRenderer.send("ambient:publish", snapshot),
    onViewing: subscribe("ambient:viewing", (viewing) => (viewing && typeof viewing === "object" ? viewing : null)),
    onAct: subscribe("ambient:act"),
  },
  point: process.platform !== "win32" ? undefined : {
    shortcut: () => ipcRenderer.invoke("point:shortcut"),
    setShortcut: (change) => fromClick("Choose a setting to change it.", () => ipcRenderer.invoke("point:set-shortcut", {
      ...(typeof change?.enabled === "boolean" ? { enabled: change.enabled } : {}),
      ...(typeof change?.key === "string" ? { key: change.key } : {}),
    })),
    start: (botId) => navigator.userActivation?.isActive === true ? ipcRenderer.invoke("point:start", String(botId)) : Promise.reject(new Error("Pointing starts from a click.")),
  },
  // This computer's page only: where the person's bots live while it has none (apps/desktop/bots-elsewhere.mjs).
  elsewhere: {
    state: () => ipcRenderer.invoke("elsewhere:state"),
    open: (id) => ipcRenderer.invoke("elsewhere:open", typeof id === "string" ? id : ""),
    stay: () => ipcRenderer.invoke("elsewhere:stay"),
    counts: () => ipcRenderer.invoke("elsewhere:counts"),
  },
  // The window's working bots for ⌘Q (main counts only this computer's page), and the menu's Stop commands.
  desktopBots: {
    busy: (names) => ipcRenderer.send("desktop-bots:busy", Array.isArray(names) ? names.slice(0, 40).map((entry) => String(entry).slice(0, 60)) : []),
    onQuitHint: subscribe("desktop-bots:quit-hint", (names) => (Array.isArray(names) ? names.map(String) : [])),
    onStop: subscribe("desktop-bots:stop", (command) => ({ all: command?.all === true })),
  },
  getCapabilities: () => ipcRenderer.invoke("desktop:capabilities"),
  companion: {
    state: () => ipcRenderer.invoke("companion:state"),
    start: () => ipcRenderer.invoke("companion:start"),
    stop: () => ipcRenderer.invoke("companion:stop"),
    keepAwake: (enabled) => ipcRenderer.invoke("companion:keep-awake", enabled),
    refreshTailscale: () => ipcRenderer.invoke("companion:refresh-tailscale"),
    pairing: (open, expectedToken) => ipcRenderer.invoke("companion:pairing", open, expectedToken),
    cloudDesktop: (deviceId, allowed) => ipcRenderer.invoke("companion:cloud-desktop", deviceId, allowed),
    browserControl: (deviceId, allowed) => ipcRenderer.invoke("companion:browser-control", deviceId, allowed),
    revoke: (deviceId) => ipcRenderer.invoke("companion:revoke", deviceId),
  },
  routines: {
    wakeState: () => ipcRenderer.invoke("routines:wake-state"),
    keepAwake: (enabled) => ipcRenderer.invoke("routines:keep-awake", { keepAwake: Boolean(enabled) }),
    keepAwakePluggedIn: (enabled) => ipcRenderer.invoke("routines:keep-awake", { pluggedIn: Boolean(enabled) }),
  },
  /** Secrets stay in the main process; the renderer sees only status and narrow actions. */
  /** Full/Custom never go through the loopback API, only the embedded server's private utilityProcess port. */
  approvals: {
    setMode: (botId, mode, options) => ipcRenderer.invoke("approvals:set-trusted-mode", botId, mode, options),
  },
  /** While held, the reload and menu shortcuts go to the page. */
  holdKeys: (held) => ipcRenderer.send("keys:hold", held === true),
  // stub: the android device tab is gone, kept for pages of older releases
  androidDevice: {
    status: () => Promise.resolve({ available: false, reasonCode: "adb-unavailable", devices: [] }),
    frame: () => Promise.reject(new Error("android device view was removed")),
    input: () => Promise.reject(new Error("android device view was removed")),
  },
  speechStart: (options) => ipcRenderer.invoke("speech:start", options),
  /** Whether this computer's spelling dictionary knows a word (lowercase); null where it cannot tell. */
  spellingKnows: (word) => {
    if (typeof word !== "string" || !word || word.length > 64) return null;
    try { return !webFrame.isWordMisspelled(word); } catch { return null; }
  },
  speechStop: () => ipcRenderer.invoke("speech:stop"),
  speechFinish: () => ipcRenderer.invoke("speech:finish"),
  onSpeechTranscript: (cb) => {
    const handler = (_event, line) => cb(line);
    ipcRenderer.on("speech:transcript", handler);
    return () => ipcRenderer.removeListener("speech:transcript", handler);
  },
  onSpeechEnd: (cb) => {
    const handler = (_event, info) => cb(info);
    ipcRenderer.on("speech:end", handler);
    return () => ipcRenderer.removeListener("speech:end", handler);
  },
  onSpeechLevel: (cb) => {
    const handler = (_event, level) => cb(level);
    ipcRenderer.on("speech:level", handler);
    return () => ipcRenderer.removeListener("speech:level", handler);
  },
  // This computer's page, or a place the person chose (PLACE_PAGE; main refuses any other): a speech service set up in
  // Settings > Voice. Main holds the keys; only whether one is saved comes back.
  voiceInput: {
    keys: {
      status: () => ipcRenderer.invoke("voice-input:keys:status"),
      set: (provider, key) => ipcRenderer.invoke("voice-input:keys:set", String(provider), String(key)),
      clear: provider => ipcRenderer.invoke("voice-input:keys:clear", String(provider)),
    },
    start: options => ipcRenderer.invoke("voice-input:start", {
      provider: String(options?.provider ?? ""),
      ...(typeof options?.language === "string" ? { language: options.language } : {}),
      ...(typeof options?.model === "string" ? { model: options.model } : {}),
      realtime: options?.realtime === true,
      ...(typeof options?.baseUrl === "string" ? { baseUrl: options.baseUrl } : {}),
      ...(options?.whisperCpp ? { whisperCpp: { binary: String(options.whisperCpp.binary ?? ""), model: String(options.whisperCpp.model ?? "") } } : {}),
    }),
    audio: (id, pcm) => {
      if (Object.prototype.toString.call(pcm) === "[object ArrayBuffer]") ipcRenderer.send("voice-input:audio", String(id), pcm);
    },
    finish: id => ipcRenderer.invoke("voice-input:finish", String(id)),
    stop: id => ipcRenderer.invoke("voice-input:stop", String(id)),
    onTranscript: subscribe("voice-input:transcript"),
    onEnd: subscribe("voice-input:end"),
    findWhisperCpp: () => ipcRenderer.invoke("voice-input:find-whisper"),
    prefs: {
      read: () => ipcRenderer.invoke("voice-input:prefs:read"),
      write: raw => ipcRenderer.invoke("voice-input:prefs:write", String(raw)),
    },
  },
  talkShortcut: {
    state: () => ipcRenderer.invoke("talk-shortcut:state"),
    set: (change) => ipcRenderer.invoke("talk-shortcut:set", {
      ...(typeof change?.enabled === "boolean" ? { enabled: change.enabled } : {}),
      ...(typeof change?.key === "string" ? { key: change.key } : {}),
    }),
  },
  callActive: (active) => ipcRenderer.invoke("call:active", active === true).then(() => undefined),
  onOpenAppSettings: (cb) => {
    appSettingsListeners.add(cb);
    return () => appSettingsListeners.delete(cb);
  },
  /** Electron 32 removed File.path, and only the preload can ask. */
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
  /** No screen field: macOS 15+ caches that status per process, so it would lie after a grant. */
  permStatus: () => ipcRenderer.invoke("perm:status"),
  permRequestMic: () => ipcRenderer.invoke("perm:request-mic"),
  permOpenSettings: (pane) => ipcRenderer.invoke("perm:open-settings", pane),
  relaunch: () => ipcRenderer.invoke("desktop:relaunch"),
  /** Only this computer's own page: asks main to hand its server the desktop key again after the server refused the window. */
  ownerResync: isLocalPage ? () => ipcRenderer.invoke("desktop:owner-resync") : undefined,

  openInstallTerminal: (command) => ipcRenderer.invoke("engine:open-terminal", command),
  copyText: (text) => ipcRenderer.invoke("clipboard:write-text", text),
  /** Unlike window.open, this still works after an asynchronous API request. */
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
  /** A provider's browser sign-in that returns to localhost on a remote workspace: listen on that port here, hand
   * back the callback, then answer the browser. `open` is false when the port is taken on this computer. */
  authRelay: {
    open: (port, path) => ipcRenderer.invoke("auth-relay:open", port, path),
    next: (port) => ipcRenderer.invoke("auth-relay:next", port),
    done: (port, result) => ipcRenderer.invoke("auth-relay:done", port, result),
    close: (port) => ipcRenderer.invoke("auth-relay:close", port),
  },
  /** Brings this window back to the front, after a sign-in finished in the browser. */
  focusWindow: () => ipcRenderer.invoke("desktop:focus-window"),
  applySkin: (skin) => ipcRenderer.invoke("desktop:skin", skin),
  windowControls: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggle-maximize"),
    close: () => ipcRenderer.invoke("window:close"),
    state: () => ipcRenderer.invoke("window:state"),
    resizeWidthBy: (deltaWidth) => ipcRenderer.invoke("window:resize-width-by", deltaWidth),
    onMaximizedChanged: subscribe("window:maximized-changed"),
  },
  onPackageInstall: (cb) => {
    packageInstallListeners.add(cb);
    if (pendingPackageInstallUrl) cb(pendingPackageInstallUrl);
    return () => packageInstallListeners.delete(cb);
  },
  onChatLink,
  setUnreadCount: (count) => ipcRenderer.send("desktop:unread-count", count, process.platform === "win32" ? unreadBadgePng(count) : null),
  desktopViewer: {
    open: (url, title, contextId) => ipcRenderer.invoke("desktop-viewer:open", url, title, contextId),
    close: (contextId) => ipcRenderer.invoke("desktop-viewer:close", contextId),
    currentState: () => ipcRenderer.invoke("desktop-viewer:state-now"),
    onState: subscribe("desktop-viewer:state"),
  },
  desktopWorkspace: {
    open: (input) => ipcRenderer.invoke("desktop-workspace:open", input),
    layout: (items) => ipcRenderer.invoke("desktop-workspace:layout", items),
    setInteractive: (contextId) => ipcRenderer.invoke("desktop-workspace:set-interactive", contextId),
    close: (contextId) => ipcRenderer.invoke("desktop-workspace:close", contextId),
    onState: subscribe("desktop-workspace:state"),
  },
  pickFolder: (current) => ipcRenderer.invoke("desktop:pick-folder", current),
  exportDiagnostics: () => ipcRenderer.invoke("desktop:export-diagnostics"),
  trail: {
    write: (events) => { if (Array.isArray(events) && events.length) ipcRenderer.send("trail:write", events.slice(0, 200)); },
  },
  saveFile: (filePath) => invokeWithPlainError("desktop:save-file", filePath),
  revealInFolder: (filePath) => ipcRenderer.invoke("desktop:reveal-file", filePath),
  openHtmlInBrowser: (source, name) => invokeWithPlainError("desktop:open-html", source, name),
  // This app's own logs folder (server.log, desktop-crashes.log); the page names no path.
  openLogsFolder: () => ipcRenderer.invoke("desktop:open-logs"),
  openAtLogin: {
    state: () => ipcRenderer.invoke("open-at-login:state"),
    set: on => on !== true || isLocalPage || navigator.userActivation?.isActive === true
      ? ipcRenderer.invoke("open-at-login:set", on === true) : Promise.reject(new Error("Turn on the switch to open Tako at login.")),
    onChanged: subscribe("open-at-login:changed"),
  },
  // An AppImage's own entry in the app menu (apps/desktop/appimage-menu-entry.mjs); this computer's page only.
  appMenuEntry: {
    state: () => ipcRenderer.invoke("app-menu-entry:state"),
    set: on => ipcRenderer.invoke("app-menu-entry:set", on === true),
  },

  /** A remote page may read the list but never change where this window goes. */
  environments: {
    onOpenSettings: subscribe("workspaces:open-settings"),
  },
  // Settings > Vault: this computer's page and a place's own page copy chosen items to another of the person's own places.
  // Values stay in main; main answers only those pages.
  vaultCopy: {
    places: () => ipcRenderer.invoke("vault-copy:places"),
    bots: (dest) => ipcRenderer.invoke("vault-copy:bots", dest),
    run: (items) => navigator.userActivation?.isActive === true
      ? ipcRenderer.invoke("vault-copy:run", items) : Promise.reject(new Error("Choose Copy to copy Vault items.")),
  },
  appUpdate: {
    state: () => ipcRenderer.invoke("app-update:state"),
    restart: () => ipcRenderer.invoke("app-update:restart"),
    download: () => ipcRenderer.invoke("app-update:download"),
    seen: () => ipcRenderer.invoke("app-update:seen"),
    open: () => ipcRenderer.invoke("app-update:open"),
    move: () => ipcRenderer.invoke("app-update:move"),
    onState: subscribe("app-update:changed"),
  },
  // Start fresh (the bot panel's reset): main checks the page and acts as this app's own sign-ins; the page sends only the typed words.
  startFresh: {
    available: () => ipcRenderer.invoke("start-fresh:available"),
    preview: () => ipcRenderer.invoke("start-fresh:preview"),
    run: typed => ipcRenderer.invoke("start-fresh:run", String(typed)),
    retry: () => ipcRenderer.invoke("start-fresh:retry"),
    finish: () => ipcRenderer.invoke("start-fresh:finish"),
    onChanged: subscribe("start-fresh:changed"),
  },
  // lending this computer to a server is gone: a stub for pages of older releases.
  computerSharing: Object.fromEntries(["state", "chooseFolder", "save", "revoke", "activity"].map(name => [name, () => Promise.reject(new Error("Lending this computer is no longer available."))])),
  confirm: message => ipcRenderer.invoke("dialog:confirm", message),
  /** The OS's own check that a person is at this computer (Touch ID, Windows Hello, polkit), else an in-app confirm.
   * Resolves true only when they pass; never rejects for a failed check. */
  requireUserPresence: reason => ipcRenderer.invoke("presence:require", typeof reason === "string" ? reason : ""),
  /** This computer's page while the chosen server isn't answering (main refuses any other sender). */
  reconnect: isLocalPage ? {
    state: () => ipcRenderer.invoke("workspace-reconnect:state"),
    onState: subscribe("workspace-reconnect:changed"),
    retry: () => ipcRenderer.invoke("workspace-reconnect:retry"),
    open: id => ipcRenderer.invoke("workspace-reconnect:open", String(id)),
    remove: () => ipcRenderer.invoke("workspace-reconnect:remove"),
  } : undefined,
  desktopProfile: {
    systemName: () => ipcRenderer.invoke("desktop-profile:system-name"),
    loginName: () => ipcRenderer.invoke("desktop-profile:login-name"),
  },
  desktopNotices: {
    state: () => ipcRenderer.invoke("desktop-notices:state"),
    seen: id => ipcRenderer.invoke("desktop-notices:seen", String(id)),
    // A Cloud or server page on 0.1.135 or older calls this as its Cloud Pro popup opens, and the whole page went blank
    // when it was missing. Nothing asks main any more: never the first showing today, so that page reports nothing.
    shown: () => Promise.resolve(false),
  },
  desktopNotifications: {
    show: (note) => ipcRenderer.invoke("desktop-notifications:show", note),
    asks: (report) => ipcRenderer.send("desktop-notifications:asks", {
      waiting: Array.isArray(report?.waiting) ? report.waiting.slice(0, 200).map(String) : [],
      settled: Array.isArray(report?.settled) ? report.settled.slice(0, 200).map(String) : [],
    }),
    withdraw: (ids) => ipcRenderer.send("desktop-notifications:withdraw", Array.isArray(ids) ? ids.slice(0, 200).map(String) : []),
    presence: () => ipcRenderer.invoke("desktop-notifications:presence"),
    onOpen: onNotificationOpen,
  },
  desktopLanguage: {
    choice: () => {
      if (languageChoice === undefined) languageChoice = savedLanguageChoice();
      return languageChoice;
    },
    set: language => {
      languageChoice = String(language);
      return ipcRenderer.invoke("desktop-language:set", languageChoice);
    },
    onChange: listener => {
      languageListeners.add(listener);
      return () => { languageListeners.delete(listener); };
    },
  },
};

contextBridge.exposeInMainWorld(
  "takoDesktop",
  isLocalPage ? bridge : Object.fromEntries(Object.entries(bridge).filter(([key]) => remoteKeys.has(key))),
);
