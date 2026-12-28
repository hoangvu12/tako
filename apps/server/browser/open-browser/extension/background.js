const HOST = "com.tako.browser_relay";
const BUILD = "";
const TAKEN_OUT = "Specified native messaging host not found.";
const NOT_ALLOWED = "Access to the specified native messaging host is forbidden.";
const QUICK_RECONNECT_AFTER_MS = 5000;
const RECONNECT_MIN = 0.1;
const RECONNECT_AT_MOST_MIN = 1;
const PING_EVERY_MS = 15000;
const PONG_WAIT_MS = 5000;
const KEEP_PERSONS_TAB_MS = 2000;
// Chrome's popup blocker lets a page open a tab for this long after a click or key.
const USER_ACTIVATION_MS = 5000;
const CLOSE_TABS_AFTER_MIN = 10;
const CLOSE_TABS_OF = "close tabs of ";
const BLOCKED = "net::ERR_BLOCKED_BY_CLIENT";
const ERROR_PAGE = "chrome-error://chromewebdata/";
const ERROR_PAGE_WITHIN_MS = 1000;
const LOADED_AGAIN_WITHIN_MS = 2000;
const LAST_LINE_OF_BOTS_SCRIPT = "//tako: a bot's script";

const TAKE_BACK_WITHIN_MS = 1500;
const CHROME_SAYS_WHY_WITHIN_MS = 500;
const CURSOR_OUT_WITHIN_MS = 500;
const TAKEN_BACK = "Chrome took your tab away during this step and Tako took it back, so it is not known whether the step worked. Look at the page before doing it again.";
const CRASHED = "The page crashed during this step and Tako loaded it again: what was typed on it is gone. Take a snapshot and start again on it.";
const MENU_IN_THE_WAY = "Another extension's menu, such as a password manager's, is open on this page, and Chrome keeps your tab from you while it is. Nothing works in this tab until it closes: open the page in a new tab with agent_browser_tab_new and set its fields there with agent_browser_eval without putting the cursor in them, or ask the person to close the menu. Once it is closed, look at the page before you do this step again.";
const LOST_ITS_TAB = /^(Detached while handling command|Debugger is not attached|Cannot access a chrome-extension:)/;
const STAYS_ON = /^(\w+\.enable|Target\.setAutoAttach|Emulation\.setFocusEmulationEnabled|Page\.(startScreencast|addScriptToEvaluateOnNewDocument))$/;
const ENDS = { "Page.stopScreencast": "Page.startScreencast", "Runtime.disable": "Runtime.enable" };
const FAILED = -32000;
const TURNED_OFF = -32011;
const STOPPED = -32014;

let port = null;
let turnedOff = false;
let hostProblem = "";
let foundNoRelay = 0;
let instance = "";
const attached = new Map();
const frames = new Map();
const connections = new Map();
const chunks = new Map();
const owners = new Map();
const groups = new Map();
const kept = new Map();
const opening = new Map();
const looked = new Map();
const lastAct = new Map();
const errorPageShown = new Map();
const taken = new Map();
const takingBack = new Map();
const inFlight = new Map();
const staysOn = new Map();
let takosAddresses = [];
let lastBlocking = Promise.resolve();

class Refusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const restored = restore();

async function restore() {
  const saved = await chrome.storage.session.get(["owners", "groups", "takosAddresses"]);
  takosAddresses = saved.takosAddresses ?? [];
  for (const [targetId, owner] of saved.owners ?? []) owners.set(targetId, owner);
  for (const [bot, byWindow] of saved.groups ?? []) groups.set(bot, byWindow);
  // The browser keeps an ended service worker's debugger attached, and refuses to attach the same extension twice.
  await Promise.all([...owners.keys()].map((targetId) => chrome.debugger.detach({ targetId }).catch(() => {})));
}

function save() {
  chrome.storage.session.set({ owners: [...owners], groups: [...groups], takosAddresses });
  showState();
}

let pingsSent = 0;
let lastPong = 0;
let pingTimer = 0;

async function connect() {
  if (port) return;
  const saved = await chrome.storage.local.get(["turnedOff", "instance"]);
  turnedOff = saved.turnedOff === true;
  instance = saved.instance ?? crypto.randomUUID().slice(0, 8);
  if (!saved.instance) await chrome.storage.local.set({ instance });
  if (port) return;
  const mine = chrome.runtime.connectNative(HOST);
  port = mine;
  const since = Date.now();
  mine.onMessage.addListener(fromRelay);
  mine.onDisconnect.addListener(() => {
    if (port !== mine) return;
    const why = chrome.runtime.lastError?.message;
    foundNoRelay = why === TAKEN_OUT ? foundNoRelay + 1 : 0;
    if (foundNoRelay === 2) return chrome.management.uninstallSelf();
    relayGone(why ?? "Tako's program ended.");
    const worked = Date.now() - since > QUICK_RECONNECT_AFTER_MS;
    if (worked) setTimeout(connect, 1000);
    reconnectLater(why !== NOT_ALLOWED && !worked);
  });
  mine.postMessage({ hello: { browser: browserName(), instance, build: BUILD, userAgent: navigator.userAgent } });
  pingsSent = lastPong = 0;
  clearInterval(pingTimer);
  pingTimer = setInterval(ping, PING_EVERY_MS);
  showState();
}

async function reconnectLater(startedForNothing) {
  const last = await chrome.alarms.get("reconnect");
  const periodInMinutes = startedForNothing ? Math.min(last.periodInMinutes * 2, RECONNECT_AT_MOST_MIN) : RECONNECT_MIN;
  if (periodInMinutes !== last.periodInMinutes) await chrome.alarms.create("reconnect", { periodInMinutes });
}

function ping() {
  const mine = port;
  const n = ++pingsSent;
  mine.postMessage({ ping: n });
  setTimeout(() => {
    if (port !== mine || lastPong >= n) return;
    relayGone("Tako's program stopped answering.");
    mine.disconnect();
    setTimeout(connect, 1000);
  }, PONG_WAIT_MS);
}

function relayGone(why) {
  hostProblem = why;
  port = null;
  clearInterval(pingTimer);
  for (const connection of connections.keys()) closeConnection(connection);
  showState();
}

function browserName() {
  const brands = (navigator.userAgentData?.brands ?? []).map(({ brand }) => brand);
  if (brands.includes("Microsoft Edge")) return "edge";
  if (brands.includes("Brave")) return "brave";
  if (brands.includes("Google Chrome")) return "chrome";
  return "chromium";
}

function send(to, message) {
  if (to.length > 0) port?.postMessage({ to, m: message });
}

function tellEveryone(message) {
  send([...connections.keys()], message);
}

function fromRelay(envelope) {
  if (envelope.pong) lastPong = Math.max(lastPong, envelope.pong);
  else if (envelope.reload) chrome.runtime.reload();
  else if (envelope.close) closeConnection(envelope.c);
  else if (envelope.chunk === undefined) answer(envelope.c, envelope.m);
  else {
    const text = (chunks.get(envelope.c) ?? "") + envelope.chunk;
    if (envelope.last) {
      chunks.delete(envelope.c);
      answer(envelope.c, JSON.parse(text));
    } else chunks.set(envelope.c, text);
  }
}

async function answer(connection, message) {
  if (!connections.has(connection)) {
    connections.set(connection, { bot: message.bot, targets: new Set(), stopped: false });
    chrome.alarms.clear(CLOSE_TABS_OF + message.bot);
  }
  await restored;
  try {
    send([connection], { id: message.id, result: (await run(connection, message)) ?? {} });
  } catch (error) {
    send([connection], { id: message.id, error: { code: error.code ?? FAILED, message: errorText(error) } });
  }
}

function errorText(error) {
  // chrome.debugger rejects with the CDP error serialized as JSON.
  try {
    return JSON.parse(error.message).message;
  } catch {
    return error.message;
  }
}

function closeConnection(connection) {
  chunks.delete(connection);
  const closed = connections.get(connection);
  if (!closed) return;
  connections.delete(connection);
  const others = [...connections.values()];
  for (const targetId of closed.targets) {
    if (attached.has(targetId) && !others.some(({ targets }) => targets.has(targetId))) detach(targetId);
  }
  if (!others.some(({ bot }) => bot === closed.bot)) chrome.alarms.create(CLOSE_TABS_OF + closed.bot, { delayInMinutes: CLOSE_TABS_AFTER_MIN });
}

async function closeTabsOf(bot) {
  await restored;
  for (const { bot: owner, tabId } of owners.values()) {
    if (owner === bot && !(await chrome.tabs.get(tabId)).active) await chrome.tabs.remove(tabId);
  }
}

async function run(connection, { method, params = {}, sessionId, bot }) {
  if (turnedOff) throw new Refusal(TURNED_OFF, "The person turned Tako off in this browser.");
  const own = connections.get(connection);
  if (own.stopped) throw stoppedByPerson();
  if (sessionId) return pageCall(own, sessionId, method, params);
  switch (method) {
    case "Target.getTargets":
      await loadUnloadedTabs(bot);
      return { targetInfos: await Promise.all((await tabsOf(bot)).map(async (tab) => ({ ...tab, inFront: await isInFront(tab.targetId), addresses: await addressesOf(tab.targetId).catch(() => null) }))) };
    case "Target.createTarget":
      return { targetId: await createTab(params, bot) };
    case "Target.attachToTarget":
      own.targets.add(params.targetId);
      await (taken.has(params.targetId) ? takeBack(params.targetId) : attach(params.targetId));
      await keepLoaded(params.targetId);
      return { sessionId: params.targetId };
    case "Target.detachFromTarget":
      own.targets.delete(params.sessionId);
      return {};
    case "Target.closeTarget":
      await closeTab(owners.get(params.targetId).tabId);
      return { success: true };
    case "Tako.closeAddresses":
      return closeAddresses(params);
    case "Tako.stop":
      return stopBot(bot);
  }
}

const stoppedByPerson = () => new Refusal(STOPPED, "The person pressed Cancel on the browser's debugging bar, which stopped your work in this browser.");

async function tabsOf(bot) {
  return (await chrome.debugger.getTargets())
    .filter(({ id, type, tabId }) => type === "page" && tabId !== undefined && owners.get(id)?.bot === bot && !owners.get(id).unchecked)
    .map(({ id, type, title, url, attached: isAttached }) => ({ targetId: id, type, title, url, attached: isAttached, canAccessOpener: false }));
}

const isInFront = (targetId) => chrome.tabs.get(owners.get(targetId).tabId).then(({ active }) => active, () => false);

async function addressesOf(targetId) {
  const { tabId } = owners.get(targetId);
  const [{ url: shown, pendingUrl: onItsWayTo }, frames] = await Promise.all([chrome.tabs.get(tabId), chrome.webNavigation.getAllFrames({ tabId })]);
  const showsErrorPage = frames?.some(({ frameId, errorOccurred }) => frameId === 0 && errorOccurred);
  return [showsErrorPage ? ERROR_PAGE : shown, ...(onItsWayTo ? [onItsWayTo] : [])];
}

async function targetOfTab(tabId) {
  for (let i = 0; i < 50; i++) {
    const target = (await chrome.debugger.getTargets()).find((one) => one.tabId === tabId);
    if (target) return target.id;
    await sleep(50);
  }
  throw new Error("The browser opened a tab that never became ready.");
}

async function createTab({ url, group }, bot) {
  // A rule names the tabs it is for, so a tab goes to its address once the rules know it.
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  const targetId = await targetOfTab(tab.id);
  owners.set(targetId, { tabId: tab.id, bot });
  await blockTakoInBotsTabs();
  if (url !== "about:blank") await chrome.tabs.update(tab.id, { url });
  // Chrome refuses to group tabs while the person drags one.
  await joinGroup(tab, group, bot).catch(() => {});
  save();
  tellOwner("Target.targetCreated", targetId);
  return targetId;
}

async function joinGroup(tab, title, bot) {
  const byWindow = groups.get(bot) ?? {};
  const known = byWindow[tab.windowId];
  const joined = known !== undefined && await chrome.tabs.group({ tabIds: [tab.id], groupId: known }).then(() => true, () => false);
  if (!joined) {
    byWindow[tab.windowId] = await chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId: tab.windowId } });
    groups.set(bot, byWindow);
  }
  await chrome.tabGroups.update(byWindow[tab.windowId], { title, color: "blue" });
}

async function closeTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.active) await showPersonsTab(tab.windowId, tabId);
  await chrome.tabs.remove(tabId);
}

// Chrome 158 gives a tab another id when it unloads it, and another DevTools target when it loads again.
chrome.tabs.onReplaced.addListener(async (tabId, before) => {
  await restored;
  const own = ownerOf(before);
  if (!own) return;
  own.tabId = tabId;
  save();
  await blockTakoInBotsTabs();
});

async function loadUnloadedTabs(bot) {
  const targets = (await chrome.debugger.getTargets()).map(({ id }) => id);
  const unloaded = [...owners].filter(([targetId, own]) => own.bot === bot && !targets.includes(targetId));
  if (unloaded.length === 0) return;
  const until = Date.now() + LOADED_AGAIN_WITHIN_MS;
  await Promise.all(unloaded.map(async ([before, own]) => {
    if ((await chrome.tabs.get(own.tabId)).discarded) await chrome.tabs.reload(own.tabId);
    const targetId = await targetOfTab(own.tabId);
    owners.delete(before);
    owners.set(targetId, own);
    while (Date.now() < until && (await chrome.tabs.get(own.tabId)).status !== "complete") await sleep(100);
  }));
  save();
}

async function keepLoaded(targetId) {
  const { tabId } = owners.get(targetId);
  const tab = await chrome.tabs.get(tabId);
  if (!kept.has(tabId)) kept.set(tabId, { targetId, autoDiscardable: tab.autoDiscardable });
  await chrome.tabs.update(tabId, { autoDiscardable: false });
  const [inView] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (inView) noteLook(tab.windowId, inView.id);
}

// Not tabs.onCreated: Chromium fills openerTabId with the tab in view when a page in the background opens one.
chrome.webNavigation.onCreatedNavigationTarget.addListener(async ({ sourceTabId, tabId }) => {
  await restored;
  const [openerId, opener] = [...owners].find(([, owner]) => owner.tabId === sourceTabId) ?? [];
  if (!opener) return;
  const [tab, openerTab] = await Promise.all([chrome.tabs.get(tabId), chrome.tabs.get(sourceTabId)]);
  const personIsThere = lastLook(openerTab.windowId, tabId) === sourceTabId;
  if (personIsThere && Date.now() - (lastAct.get(openerId) ?? 0) > USER_ACTIVATION_MS) return;
  if (!personIsThere) {
    opening.set(tabId, Date.now());
    if (tab.active) showPersonsTab(tab.windowId, tabId);
  }
  const targetId = await targetOfTab(tabId);
  const own = { tabId, bot: opener.bot, scripted: opener.scripted, unchecked: true };
  owners.set(targetId, own);
  await blockTakoInBotsTabs();
  if (await closeIfItShowsTako(own)) return;
  delete own.unchecked;
  save();
  tellOwner("Target.targetCreated", targetId);
  if (!personIsThere) await putBeside(tab, openerTab);
});

const isTakos = (url) => takosAddresses.some((address) => new RegExp(address).test(url));
const ownerOf = (tabId) => [...owners.values()].find((owner) => owner.tabId === tabId);

async function closeAddresses({ ports, hosts }) {
  const now = [
    ...ports.map((port) => `^(http|ws)s?://[^/]*:${port}/`),
    ...hosts.map((host) => `^(http|ws)s?://([^/]*@)?${host.replace(/[.[\]]/g, "\\$&")}/`),
  ];
  if (String(now) === String(takosAddresses)) return;
  takosAddresses = now;
  save();
  await blockTakoInBotsTabs();
  for (const own of owners.values()) await closeIfItShowsTako(own);
}

function blockTakoInBotsTabs() {
  lastBlocking = lastBlocking.catch(() => {}).then(async () => {
    const tabIds = [...owners.values()].map(({ tabId }) => tabId);
    const resourceTypes = Object.values(chrome.declarativeNetRequest.ResourceType);
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: (await chrome.declarativeNetRequest.getSessionRules()).map(({ id }) => id),
      addRules: tabIds.length === 0 ? [] : takosAddresses.map((regexFilter, i) => ({ id: i + 1, action: { type: "block" }, condition: { regexFilter, tabIds, resourceTypes } })),
    });
  });
  return lastBlocking;
}

async function closeIfItShowsTako(own) {
  const shown = (await chrome.webNavigation.getAllFrames({ tabId: own.tabId }))?.find(({ url, errorOccurred }) => !errorOccurred && isTakos(url));
  if (shown) await closeForTako(own, shown.url);
  return shown !== undefined;
}

async function closeForTako(own, url) {
  tellNotOpened(own, url);
  await closeTab(own.tabId).catch(() => {});
}

const tellNotOpened = ({ bot }, url) => tellEveryone({ method: "Tako.notOpened", params: { url }, bot });

// A page can be on its way in a new tab before the tab has its rule.
chrome.webNavigation.onCommitted.addListener(async ({ tabId, url }) => {
  await restored;
  const own = ownerOf(tabId);
  if (own && isTakos(url)) await closeForTako(own, url);
});

chrome.webNavigation.onErrorOccurred.addListener(async ({ tabId, url, error }) => {
  await restored;
  const own = ownerOf(tabId);
  if (own && error === BLOCKED && isTakos(url)) tellNotOpened(own, url);
  errorPageShown.get(tabId)?.();
});

// The debugger answers when the request is blocked, webNavigation names the address once the tab shows the browser's error page.
async function untilErrorPage(tabId) {
  await Promise.race([new Promise((shown) => errorPageShown.set(tabId, shown)), sleep(ERROR_PAGE_WITHIN_MS)]);
  errorPageShown.delete(tabId);
}

async function putBeside(tab, opener) {
  if (opener.windowId === tab.windowId) {
    if (opener.groupId >= 0) await chrome.tabs.group({ tabIds: [tab.id], groupId: opener.groupId });
  } else if ((await chrome.windows.get(tab.windowId)).type === "popup") await chrome.windows.update(tab.windowId, { state: "minimized" });
}

async function tellOwner(method, targetId) {
  const { bot } = owners.get(targetId);
  const targetInfo = (await tabsOf(bot)).find((tab) => tab.targetId === targetId);
  if (targetInfo) tellEveryone({ method, params: { targetInfo }, bot });
}

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (change.url === undefined && change.title === undefined) return;
  await restored;
  const own = [...owners].find(([, owner]) => owner.tabId === tabId);
  if (own) tellOwner("Target.targetInfoChanged", own[0]);
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (Date.now() - (opening.get(tabId) ?? 0) < KEEP_PERSONS_TAB_MS) showPersonsTab(windowId, tabId);
  else noteLook(windowId, tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId, { windowId, isWindowClosing }) => {
  opening.delete(tabId);
  kept.delete(tabId);
  if (isWindowClosing) looked.delete(windowId);
  else looked.set(windowId, looksWithout(windowId, tabId));
  await restored;
  for (const [targetId, owner] of owners) {
    if (owner.tabId !== tabId) continue;
    owners.delete(targetId);
    lastAct.delete(targetId);
    staysOn.delete(targetId);
    inFlight.delete(targetId);
    if (taken.delete(targetId)) forwardDetached(targetId, "target_closed");
    save();
    tellEveryone({ method: "Target.targetDestroyed", params: { targetId }, bot: owner.bot });
  }
});

const looksWithout = (windowId, tabId) => (looked.get(windowId) ?? []).filter((id) => id !== tabId);
const lastLook = (windowId, except) => looksWithout(windowId, except).at(-1);

function noteLook(windowId, tabId) {
  looked.set(windowId, [...looksWithout(windowId, tabId), tabId]);
}

async function showPersonsTab(windowId, insteadOf) {
  const before = lastLook(windowId, insteadOf);
  looked.set(windowId, looksWithout(windowId, insteadOf));
  if (before !== undefined) await chrome.tabs.update(before, { active: true });
}

async function pageCall(own, sessionId, method, params) {
  const targetId = frames.get(sessionId) ?? sessionId;
  if (/^(Input|Runtime|Page\.navigate)/.test(method)) lastAct.set(targetId, Date.now());
  if (method === "Runtime.evaluate" && params.expression.includes(LAST_LINE_OF_BOTS_SCRIPT)) {
    owners.get(targetId).scripted = true;
    save();
  }
  if (taken.has(targetId)) {
    await takeBack(targetId);
    if (params.objectId || /^Input\.(insertText|dispatchKeyEvent)$/.test(method)) throw new Refusal(FAILED, TAKEN_BACK);
  }
  try {
    const result = await orCrash(targetId, chrome.debugger.sendCommand(targetId === sessionId ? { targetId } : { targetId, sessionId }, method, params));
    if (targetId === sessionId) noteStaysOn(targetId, method, params);
    if (method === "Page.navigate" && result.errorText === BLOCKED) await untilErrorPage(owners.get(targetId).tabId);
    return result;
  } catch (error) {
    const text = errorText(error), isLost = targetId === sessionId && LOST_ITS_TAB.test(text);
    if (isLost) for (const until = Date.now() + CHROME_SAYS_WHY_WITHIN_MS; attached.has(targetId) && Date.now() < until;) await sleep(20);
    if (own.stopped) throw stoppedByPerson();
    if (isLost && attached.has(targetId) && !taken.has(targetId)) taken.set(targetId, { reason: text });
    if (taken.has(targetId)) await takeBack(targetId);
    if (!isLost || !attached.has(targetId)) throw error;
    if (method === "Input.dispatchMouseEvent") return {};
    throw new Refusal(FAILED, TAKEN_BACK);
  }
}

function orCrash(targetId, sent) {
  const underWay = inFlight.get(targetId) ?? new Set();
  inFlight.set(targetId, underWay);
  return new Promise((done, fail) => {
    underWay.add(fail);
    sent.then(done, fail).finally(() => underWay.delete(fail));
  });
}

function noteStaysOn(targetId, method, params) {
  const on = staysOn.get(targetId) ?? new Map();
  staysOn.set(targetId, on);
  on.delete(ENDS[method]);
  if (STAYS_ON.test(method)) on.set(method.endsWith("NewDocument") ? JSON.stringify(params) : method, { method, params });
}

function takeBack(targetId) {
  if (!takingBack.has(targetId)) takingBack.set(targetId, takeBackNow(targetId).finally(() => takingBack.delete(targetId)));
  return takingBack.get(targetId);
}

async function takeBackNow(targetId) {
  const lost = taken.get(targetId);
  const until = Date.now() + (lost.isHeld ? 0 : TAKE_BACK_WITHIN_MS);
  while (!(await (lost.crashed ? loadAgain(targetId) : attachAgain(targetId)).then(() => true, (error) => { lost.refused = errorText(error); }))) {
    if (!owners.has(targetId)) throw new Error("The tab was closed.");
    if (!isUsed(targetId)) throw new Error("The bot let go of the tab.");
    if (Date.now() < until) { await sleep(100); continue; }
    if (!lost.isHeld) tellTaken(targetId, lost, true);
    lost.isHeld = true;
    throw new Refusal(FAILED, lost.refused.includes("chrome-extension://") ? MENU_IN_THE_WAY : lost.refused);
  }
  taken.delete(targetId);
  tellTaken(targetId, lost, false);
}

function isUsed(targetId) {
  return [...connections.values()].some((own) => !own.stopped && own.targets.has(targetId));
}

function tellTaken(targetId, { reason, refused, crashed = false }, isHeld) {
  tellEveryone({ method: "Tako.tabTaken", params: { reason: refused ? `${reason}; ${refused}` : reason, crashed, isHeld }, bot: owners.get(targetId).bot });
}

async function attachAgain(targetId) {
  const lost = taken.get(targetId);
  await Promise.race([cursorOut(owners.get(targetId).tabId, !lost.isMarked), sleep(CURSOR_OUT_WITHIN_MS)]);
  lost.isMarked = true;
  await attach(targetId);
  await chrome.debugger.sendCommand({ targetId }, "Runtime.evaluate", { expression: "0" });
  for (const { method, params } of staysOn.get(targetId)?.values() ?? []) await chrome.debugger.sendCommand({ targetId }, method, params);
}

async function cursorOut(tabId, marks) {
  const run = (target, args) => chrome.scripting.executeScript({ target: { tabId, ...target }, world: "MAIN", injectImmediately: true, func: takeCursorOut, args }).catch(() => {});
  await run({}, [marks]);
  await run({ allFrames: true }, [false]);
}

function takeCursorOut(marks) {
  let at = document.activeElement;
  for (let inner = at; inner; inner = at.shadowRoot?.activeElement ?? at.contentDocument?.activeElement) at = inner;
  if (marks) Object.defineProperty(document, "__takoField", { value: at && (at.isContentEditable || /^(INPUT|TEXTAREA)$/.test(at.tagName)) ? at : null, configurable: true });
  at?.blur();
}

async function loadAgain(targetId) {
  await chrome.debugger.sendCommand({ targetId }, "Page.reload", {});
  const { tabId } = owners.get(targetId);
  for (const until = Date.now() + LOADED_AGAIN_WITHIN_MS; Date.now() < until && (await chrome.tabs.get(tabId)).status !== "complete";) await sleep(100);
}

function attach(targetId) {
  if (!attached.has(targetId)) {
    attached.set(targetId, chrome.debugger.attach({ targetId }, "1.3").then(showState, (error) => {
      attached.delete(targetId);
      throw error;
    }));
  }
  return attached.get(targetId);
}

function detach(targetId) {
  const attaching = attached.get(targetId);
  letGo(targetId, "turned_off");
  attaching.then(() => chrome.debugger.detach({ targetId })).catch(() => {});
  showState();
}

function letGo(targetId, reason) {
  attached.delete(targetId);
  leaveFrames(targetId);
  for (const [tabId, { targetId: keptTarget, autoDiscardable }] of kept) {
    if (keptTarget !== targetId) continue;
    kept.delete(tabId);
    chrome.tabs.update(tabId, { autoDiscardable }).catch(() => {});
  }
  forwardDetached(targetId, reason);
}

function leaveFrames(targetId) {
  for (const [sessionId, parent] of frames) {
    if (parent !== targetId) continue;
    frames.delete(sessionId);
    forward(targetId, { method: "Target.detachedFromTarget", params: { sessionId }, sessionId: targetId });
  }
}

function forwardDetached(targetId, reason) {
  forward(targetId, { method: "Target.detachedFromTarget", params: { sessionId: targetId, targetId, reason } });
}

function forward(targetId, message) {
  send([...connections].filter(([, { targets }]) => targets.has(targetId)).map(([connection]) => connection), message);
}

chrome.debugger.onEvent.addListener(({ targetId, sessionId = targetId }, method, params = {}) => {
  if (method === "Target.attachedToTarget") frames.set(params.sessionId, targetId);
  if (method === "Target.detachedFromTarget") frames.delete(params.sessionId);
  if (method === "Inspector.targetCrashed" && sessionId === targetId) {
    taken.set(targetId, { reason: method, crashed: true });
    for (const fail of inFlight.get(targetId) ?? []) fail(new Refusal(FAILED, CRASHED));
    return;
  }
  forward(targetId, { method, params, sessionId });
});

chrome.debugger.onDetach.addListener(({ targetId }, reason) => {
  if (reason === "canceled_by_user") stopBot(owners.get(targetId)?.bot);
  if (reason === "target_closed" && owners.has(targetId)) {
    attached.delete(targetId);
    leaveFrames(targetId);
    if (!takingBack.has(targetId)) taken.set(targetId, { reason });
  } else letGo(targetId, reason);
  showState();
});

async function stopBot(bot) {
  for (const [connection, own] of connections) {
    if (own.bot !== bot || own.stopped) continue;
    own.stopped = true;
    send([connection], { method: "Tako.stopped", params: {} });
  }
  await endScripts((own) => own.bot === bot);
}

async function endScripts(ofBot) {
  for (const own of owners.values()) {
    if (!own.scripted || !ofBot(own)) continue;
    delete own.scripted;
    // Chrome doesn't discard a tab in view.
    await chrome.tabs.discard(own.tabId).catch(() => chrome.tabs.reload(own.tabId));
  }
  save();
}

const downloads = new Set();

chrome.downloads.onCreated.addListener(({ id, url, finalUrl, filename }) => {
  if (connections.size === 0) return;
  downloads.add(id);
  const suggestedFilename = filename.split(/[\\/]/).pop() || new URL(finalUrl || url).pathname.split("/").pop() || "download";
  tellEveryone({ method: "Browser.downloadWillBegin", params: { guid: `download-${id}`, url: finalUrl || url, startUrl: url, suggestedFilename } });
});

chrome.downloads.onChanged.addListener(async ({ id, state }) => {
  if (!downloads.has(id) || !["complete", "interrupted"].includes(state?.current)) return;
  downloads.delete(id);
  const [download] = await chrome.downloads.search({ id });
  const params = { guid: `download-${id}`, state: state.current === "complete" ? "completed" : "canceled", receivedBytes: download?.bytesReceived ?? 0, totalBytes: download?.totalBytes ?? 0 };
  tellEveryone({ method: "Browser.downloadProgress", params: { ...params, ...(params.state === "completed" && download && { filePath: download.filename }) } });
});

chrome.action.onClicked.addListener(async () => {
  turnedOff = !turnedOff;
  await chrome.storage.local.set({ turnedOff });
  if (turnedOff) {
    for (const targetId of attached.keys()) detach(targetId);
    await endScripts(() => true);
  }
  showState();
});

function showState() {
  const show = (text, color, title) => {
    chrome.action.setBadgeText({ text });
    chrome.action.setBadgeBackgroundColor({ color });
    chrome.action.setTitle({ title });
  };
  if (turnedOff) show("OFF", "#5f6368", "Tako is off in this browser. Click to turn it on.");
  else if (!port) show("!", "#d93025", `Tako isn't reachable: ${hostProblem}`);
  else if (attached.size > 0) show(String(attached.size), "#1a73e8", `Bots work in ${attached.size} of the tabs. Click to turn Tako off here.`);
  else show("", "#5f6368", "Tako is on. Click to turn it off in this browser.");
}

chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
// An open native port keeps the worker alive (Chrome 105+), but a starved one is still ended; only an alarm starts it again.
chrome.alarms.get("reconnect").then((known) => known ?? chrome.alarms.create("reconnect", { periodInMinutes: RECONNECT_MIN }));
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name.startsWith(CLOSE_TABS_OF)) closeTabsOf(name.slice(CLOSE_TABS_OF.length));
  else connect();
});
connect();
