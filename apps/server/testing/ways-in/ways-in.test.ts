import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { FOR_CHATS_ONLY, FOR_EVERYBODY, FOR_THE_OWNER } from "../../../../tests/base/addresses.ts";
import { DOORS, type Answer, type Door } from "../../../../packages/shared/ways-in.ts";
import { findAction } from "../../action-catalog/index.ts";
import { fullInputSchema } from "../../drivers/agents-catalog.ts";
import { serverRoutes } from "../server-routes.ts";
import { botField } from "./answers-bot-fields.ts";
import { countDoors, score, scoreTable } from "./doors.ts";
import { addressesIn, eachWord, otherAddressesIn } from "./read-addresses.ts";
import { pageFunctionsIn, shellIn } from "./read-desktop.ts";
import { liveIn, takenIn } from "./read-live.ts";
import { messageBoxIn, chatAppIn, headlessIn, terminalIn } from "./read-typed.ts";
import { fieldsOf, kindsOf } from "./read-types.ts";
import { FIRST_GAPS, HOW_TO_ANSWER, NOTHING_WRONG, OPEN_GAPS, rollCall } from "./roll-call.ts";
import { settingsActionsChange } from "./settings.ts";

const counted = countDoors();
const doors = Object.keys(DOORS) as Door[];
const everyAnswer = doors.flatMap((door) => Object.entries(counted[door].answers).map(([way, answer]) => ({ way, answer })));

const HOW_TO_LIST = `
missing: the server answers at this address and tests/base/addresses.ts does not list it, so nobody tries it without a sign-in.
Write it as a request would, with xx for each id, into one of its three lists:
  FOR_THE_OWNER: a device for chats only is refused there. Nearly every new address.
  FOR_CHATS_ONLY: such a device may use it (CLIENT_ALLOW in apps/server/request-auth.ts).
  FOR_EVERYBODY: it answers without a sign-in, and what it says to a stranger stands in tests/integration/who-is-let-in.integration.test.ts.
gone: the server has no such address or method any more, so take it out of the list.`;

describe("every way a person can change the app", () => {
  it.each(doors)("has an answer for what a bot does about it: %s", (door) => {
    const { ways, answers } = counted[door];
    expect(ways.length).toBeGreaterThan(0);
    expect(rollCall(door, ways, answers), HOW_TO_ANSWER).toEqual(NOTHING_WRONG);
  });

  it("leaves nothing new open: the list of gaps only gets shorter", () => {
    const added = doors.flatMap((door) => (OPEN_GAPS[door] ?? []).filter((way) => !(FIRST_GAPS[door] ?? []).includes(way)));
    expect(added, "a new way in gets an answer, never a line in open-gaps.json").toEqual([]);
  });

  it("is answered by an Action or tool a bot really has", () => {
    const wrong = everyAnswer.flatMap(({ way, answer }) => {
      if ("tool" in answer) return fullInputSchema(answer.tool) ? [] : [`${way}: no bot tool is called ${answer.tool}`];
      if (!("action" in answer)) return [];
      const action = findAction(answer.action);
      if (!action) return [`${way}: no Action is called ${answer.action}`];
      if (action.personOnly) return [`${way}: a bot may not run ${answer.action}; answer with { person } and the place`];
      const field = botField(way);
      return field && !(field in action.input.shape) ? [`${way}: ${answer.action} doesn't set it`] : [];
    });
    expect(wrong).toEqual([]);
  });

  it("stands among the addresses that are tried without a sign-in, in tests/base/addresses.ts", () => {
    const listed = [...FOR_EVERYBODY, ...FOR_CHATS_ONLY, ...FOR_THE_OWNER];
    const routes = serverRoutes().flatMap(({ shown, matches, methods }) => {
      const words = eachWord(shown);
      return words.map((one) => ({ shown: one, methods, matches: words.length === 1 ? matches : new RegExp(`^${one}$`) }));
    });
    const missing = routes.flatMap(({ shown, matches, methods }) => {
      const same = listed.filter(({ path }) => matches.test(path));
      if (shown.includes("${")) return same.length ? [] : [shown];
      return methods.filter((method) => !same.some((one) => one.method === method)).map((method) => `${method} ${shown}`);
    });
    const gone = listed.filter(({ method, path }) => !routes.some(({ matches, methods }) => methods.some((one) => one === method) && matches.test(path)))
      .map(({ method, path }) => `${method} ${path}`);
    expect({ missing, gone }, HOW_TO_LIST).toEqual({ missing: [], gone: [] });
  });

  it("adds up to a score", () => {
    console.log(scoreTable(Object.fromEntries(doors.map((door) => [door, score(counted[door])]))));
    const shelf = score({
      ways: ["POST /fill", "POST /burn", "GET /shelf", "PUT /key", "POST /ping"],
      answers: { "POST /fill": { tool: "run_command" }, "PUT /key": { person: { place: "vault" }, why: "a key" }, "POST /ping": { notAPersons: "the app" } },
      byAnActionsOwnRoute: new Map([["PATCH /bot", [{ id: "bot.set-name" }]], ["POST /login", [{ id: "login.add" }]], ["GET /bot", [{ id: "bot.list" }]]]),
    });
    expect(shelf).toEqual({ byABot: 2, needsThePerson: 2, notAPersons: 1, open: 1 });
    expect(scoreTable({ api: shelf }).split("\n").at(-1)).toMatch(/^all +2 +2 +1 +80\.0% +1$/);
  });
});

const bridge = (functions: string) => ({ file: "preload.cjs", text: `const { contextBridge, ipcRenderer } = require("electron");\ncontextBridge.exposeInMainWorld("takoDesktop", { ${functions} });` });
const menu = (items: string) => [{ file: "apps/desktop/menu.mjs", text: `import { Menu } from "electron";\nMenu.buildFromTemplate([${items}]);` }];
const route = (check: string) => `if (${check}) return json(res, 200, {});\n`;

const SHELF_ACTIONS = ["fill", "clear"].map((word) => ({ method: "POST", path: `/api/shelf/${word}` }));

const setting = (fields: Record<string, z.ZodType>) => ({ method: "PATCH" as const, path: "/api/config", personOnly: null, input: z.strictObject(fields) });
const notChanged = (ways: string[]) => { const changed = settingsActionsChange(ways, [setting({ lamp: z.strictObject({ on: z.boolean().optional() }).optional() })]); return ways.filter((way) => !changed.has(way)); };

const EXAMPLES: Record<string, { door: Door; before: string[]; after: string[]; added: string }> = {
  "a route": {
    door: "api",
    before: addressesIn([{ file: "a.ts", text: route('path === "/api/shelf" && method === "POST"') }], []).counted,
    after: addressesIn([{ file: "a.ts", text: route('path === "/api/shelf" && method === "POST"') }, { file: "b.ts", text: route('path === "/api/shelf" && method === "DELETE"') }], []).counted,
    added: "DELETE /api/shelf",
  },
  "an operation behind a route that has Actions": {
    door: "api",
    before: addressesIn([{ file: "a.ts", text: `const m = path.match(/^\\/api\\/shelf\\/(fill|clear)$/);\n${route('m && method === "POST"')}` }], SHELF_ACTIONS).counted,
    after: addressesIn([{ file: "a.ts", text: `const m = path.match(/^\\/api\\/shelf\\/(fill|clear|burn)$/);\n${route('m && method === "POST"')}` }], SHELF_ACTIONS).counted,
    added: "POST /api/shelf/burn",
  },
  "a method far below its route": {
    door: "api",
    before: addressesIn([{ file: "a.ts", text: `const m = path === "/api/shelf";\n${route('m && method === "POST"')}` }], []).counted,
    after: addressesIn([{ file: "a.ts", text: `const m = path === "/api/shelf";\n${route('m && method === "POST"')}${"work();\n".repeat(200)}${route('m && method === "DELETE"')}` }], []).counted,
    added: "DELETE /api/shelf",
  },
  "a setting": {
    door: "api",
    before: notChanged(["setting.lamp.on"]),
    after: notChanged(["setting.lamp.on", "setting.lamp.colour"]),
    added: "setting.lamp.colour",
  },
  "an address outside /api/": {
    door: "other-addresses",
    before: otherAddressesIn([{ file: "apps/server/a.ts", text: 'if (path === "/health") answer();' }]),
    after: otherAddressesIn([{ file: "apps/server/a.ts", text: 'const RESET_PATH = "/reset";\nif (path === "/health") answer();\nif (url.pathname === RESET_PATH) reset();' }]),
    added: "/reset in a.ts",
  },
  "a desktop function": {
    door: "desktop",
    before: pageFunctionsIn(bridge('dock: { state: () => ipcRenderer.invoke("dock:state") }')),
    after: pageFunctionsIn(bridge('dock: { state: () => ipcRenderer.invoke("dock:state"), ...(process.platform === "win32" ? { clear: () => ipcRenderer.invoke("dock:clear") } : {}) }')),
    added: "dock.clear",
  },
  "a live connection": {
    door: "live",
    before: liveIn([{ file: "a.ts", text: "new WebSocket(url)" }]),
    after: liveIn([{ file: "a.ts", text: "new WebSocket(url)" }, { file: "b.ts", text: "new window.RTCPeerConnection()" }]),
    added: "RTCPeerConnection opened in b.ts",
  },
  "a live connection the server takes": {
    door: "live",
    before: takenIn([{ file: "a.ts", text: "upgrades.route(isOurs)" }]),
    after: takenIn([{ file: "a.ts", text: "upgrades.route(isOurs)" }, { file: "b.ts", text: 'server.on("upgrade", take)' }]),
    added: "WebSocket taken in b.ts",
  },
  "a menu item": {
    door: "desktop-shell",
    before: shellIn(menu('{ label: "Quit", click: quit }')),
    after: shellIn(menu('{ label: "Quit", click: quit }, { label: "Erase", submenu: [{ label: "Erase it all", click: erase }] }')),
    added: "menu.mjs: Erase it all",
  },
  "a shortcut": {
    door: "desktop-shell",
    before: shellIn([{ file: "apps/desktop/a.mjs", text: "createShortcut({ globalShortcut, keys: TALK_KEYS, onPress })" }]),
    after: shellIn([{ file: "apps/desktop/a.mjs", text: "createShortcut({ globalShortcut, keys: TALK_KEYS, onPress });\ncreateShortcut({ globalShortcut, keys: ERASE_KEYS, onPress })" }]),
    added: "a.mjs: shortcut ERASE_KEYS",
  },
  "a link that opens the app": {
    door: "desktop-shell",
    before: shellIn([{ file: "apps/desktop/a.mjs", text: 'if (link.startsWith("tako://thread/")) open(link);' }]),
    after: shellIn([{ file: "apps/desktop/a.mjs", text: 'if (link.startsWith("tako://thread/")) open(link);\nif (url.hostname === "erase") erase();' }]),
    added: "link tako://erase",
  },
  "a kind of message over a live connection": {
    door: "live",
    before: kindsOf({ file: "a.ts", text: 'type Input = { type: "mouse" } | { type: "key" };' }, "Input", "type"),
    after: kindsOf({ file: "a.ts", text: 'type Input = { type: "mouse" } | { type: "key" | "erase" };' }, "Input", "type"),
    added: "erase",
  },
  "a choice inside a saved one": {
    door: "saved",
    before: fieldsOf({ file: "a.ts", text: "interface Prefs { speed: number }" }, "Prefs"),
    after: fieldsOf({ file: "a.ts", text: "interface Prefs { speed: number; quiet?: boolean }" }, "Prefs"),
    added: "quiet",
  },
  "a terminal command": {
    door: "typed",
    before: terminalIn({ file: "cli.ts", text: 'if (argv[0] === "pair") pair();' }),
    after: terminalIn({ file: "cli.ts", text: 'if (argv[0] === "pair" || argv[0] === "erase") run();' }),
    added: "tako erase",
  },
  "a command for scripts": {
    door: "typed",
    before: headlessIn({ file: "args.ts", text: "const VERBS = { send: {} };" }),
    after: headlessIn({ file: "args.ts", text: 'const VERBS = { send: {}, "team erase": {} };' }),
    added: "tako team erase",
  },
  "a command in a chat app": {
    door: "typed",
    before: chatAppIn([{ file: "bridge.ts", text: 'if (command === "new") fresh();' }]),
    after: chatAppIn([{ file: "bridge.ts", text: 'if (command === "new" || ["erase"].includes(command)) fresh();' }]),
    added: "chat app /erase",
  },
  "a command in the message box": {
    door: "typed",
    before: messageBoxIn({ file: "commands.ts", text: 'type ComposerSlashCommandId = "new";' }),
    after: messageBoxIn({ file: "commands.ts", text: 'type ComposerSlashCommandId = "new" | "erase";' }),
    added: "message box /erase",
  },
};

describe.each(Object.entries(EXAMPLES))("adding %s", (_what, { door, before, after, added }) => {
  const answer: Answer = { tool: "run_command" };
  const answered = Object.fromEntries(before.map((way) => [way, answer]));

  it("fails until it has an answer, and fails again when it goes and the answer stays", () => {
    expect(rollCall(door, before, answered, [])).toEqual(NOTHING_WRONG);
    expect(rollCall(door, after, answered, [])).toEqual({ ...NOTHING_WRONG, noAnswer: [added] });
    expect(rollCall(door, after, { ...answered, [added]: answer }, [])).toEqual(NOTHING_WRONG);
    expect(rollCall(door, before, { ...answered, [added]: answer }, [])).toEqual({ ...NOTHING_WRONG, answerForNothing: [added] });
  });

  it("takes its line off the list of gaps once it has an answer or is gone", () => {
    expect(rollCall(door, after, answered, [added])).toEqual(NOTHING_WRONG);
    expect(rollCall(door, after, { ...answered, [added]: answer }, [added]).gapThatIsClosed).toEqual([added]);
    expect(rollCall(door, before, answered, [added]).gapThatIsClosed).toEqual([added]);
  });
});
