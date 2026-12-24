import { runInNewContext } from "node:vm";
import ts from "typescript";

import { eachNode, sourceOf, sourcesUnder, unique, type Source } from "./read-source.ts";
import { kindsIn } from "./read-types.ts";

export const PAGE_BRIDGE = "apps/desktop/preload.cjs";
const PLATFORMS = ["darwin", "win32", "linux"] as const;
const PROBE = "a channel the page chooses";

type Bridge = Record<string, unknown>;
interface Exposed { name: string; api: Bridge; sent: string[] }

function load({ text }: Source, platform: string): Exposed[] {
  const sent: string[] = [];
  const says = (channel: unknown) => { sent.push(String(channel)); };
  const exposed: Exposed[] = [];
  const electron = {
    ipcRenderer: { on() {}, removeListener() {}, send: says, sendSync(channel: unknown) { says(channel); return null; }, invoke: async (channel: unknown) => says(channel) },
    contextBridge: { exposeInMainWorld: (name: string, api: Bridge) => { exposed.push({ name, api, sent }); } },
    webUtils: { getPathForFile: () => "" }, webFrame: {},
  };
  runInNewContext(text, {
    require: () => electron, console, navigator: {}, location: { origin: "http://127.0.0.1", pathname: "/" },
    process: { argv: [], platform, arch: "x64" },
  });
  return exposed;
}

function functionsOf({ name, api, sent }: Exposed): { way: string; anyChannel: boolean }[] {
  const found: { way: string; anyChannel: boolean }[] = [];
  const walk = (at: Bridge, prefix: string) => {
    for (const [key, value] of Object.entries(at)) {
      if (typeof value === "function") {
        const before = sent.length;
        const onlyListens = /^on(?:[A-Z]|$)/.test(key) && (() => { try { value(() => {}, () => {}); return sent.length === before; } catch { return false; } })();
        if (onlyListens) continue;
        let anyChannel = false;
        if (/^(?:send|invoke)$/.test(key)) {
          try { void value(PROBE); } catch {}
          anyChannel = sent.slice(before).includes(PROBE);
        }
        found.push({ way: prefix + key, anyChannel });
      } else if (value && typeof value === "object") walk(value as Bridge, `${prefix}${key}.`);
    }
  };
  walk(api, name === "duskDesktop" ? "" : `${name}.`);
  return found;
}

const isBridge = ({ text }: Source) => /\bexposeInMainWorld\(/.test(text);

export const pageFunctionsIn = (source: Source): string[] => unique(PLATFORMS.flatMap((platform) => load(source, platform).flatMap(functionsOf).map(({ way }) => way)));

function channelsSentThrough(name: string, sources: readonly Source[]): string[] {
  const channels: string[] = [];
  for (const source of sources) {
    if (!source.text.includes(`window.${name}`)) continue;
    eachNode(source, (node) => {
      if (!ts.isCallExpression(node) || !/^(?:window\.\w+\.)?(?:send|invoke)$/.test(node.expression.getText())) return;
      const channel = node.arguments[0];
      channels.push(`${name}.send ${channel && ts.isStringLiteralLike(channel) ? channel.text : `(unreadable channel in ${source.file})`}`);
    });
  }
  return channels;
}

const windowFunctionsIn = (sources: readonly Source[]): string[] => sources.filter((source) => isBridge(source) && source.file !== PAGE_BRIDGE)
  .flatMap((bridge) => PLATFORMS.flatMap((platform) => load(bridge, platform).flatMap((exposed) => functionsOf(exposed).flatMap(({ way, anyChannel }) => (anyChannel ? channelsSentThrough(exposed.name, sources) : [way])))));

const CHOSEN = new Set(["click", "role"]);
const KEYS_OR_ICON = /^(?:globalShortcut\.register|Tray|\w+\.setJumpList|\w+\.setUserTasks|\w+\.dock\.setMenu|TouchBar)$/;

function menusIn(source: Source): string[] {
  const inFile = source.file.replace("apps/desktop/", "");
  const ways: string[] = [];
  let unnamed = 0;
  const makesMenus = /\bMenu\b|MenuItem/.test(source.text);
  eachNode(source, (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const field = (name: string) => node.properties.find((one): one is ts.PropertyAssignment => ts.isPropertyAssignment(one) && one.name.getText() === name)?.initializer;
      const shorthand = node.properties.some((one) => ts.isShorthandPropertyAssignment(one) && CHOSEN.has(one.name.text));
      const role = makesMenus ? field("role") : undefined;
      if (field("submenu") || !(field("click") || role || shorthand)) return;
      const shown = role ?? field("id") ?? field("label");
      ways.push(`${inFile}: ${shown && ts.isStringLiteralLike(shown) ? shown.text : shown?.getText() ?? `item without a name ${++unnamed}`}`);
    }
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && KEYS_OR_ICON.test(node.expression.getText())) ways.push(`${inFile}: ${node.expression.getText()}`);
    if (ts.isCallExpression(node) && node.expression.getText() === "createShortcut") {
      ways.push(`${inFile}: shortcut ${/\bkeys: ([\w.]+)/.exec(node.getText())?.[1] ?? "(unreadable keys)"}`);
    }
    if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text === "before-input-event") ways.push(`${inFile}: keys pressed in a window`);
  });
  return ways;
}

const OUR_LINK = /^\^?duskbot:(?:\\?\/){2}([a-z][\w-]*)/;

function linksIn(source: Source): string[] {
  if (!/\bduskbot:/.test(source.text)) return [];
  const hosts: string[] = [];
  eachNode(source, (node) => {
    const written = ts.isStringLiteralLike(node) ? node.text : ts.isRegularExpressionLiteral(node) ? node.text.slice(1) : "";
    const host = OUR_LINK.exec(written)?.[1];
    if (host) hosts.push(host);
    if (ts.isBinaryExpression(node) && node.left.getText().endsWith(".hostname") && ts.isStringLiteralLike(node.right) && /^[a-z][\w-]*$/.test(node.right.text)) hosts.push(node.right.text);
  });
  return hosts.map((host) => `link duskbot://${host}`);
}

export const shellIn = (sources: readonly Source[]): string[] => unique([...windowFunctionsIn(sources), ...sources.flatMap(menusIn), ...sources.flatMap(linksIn)]);

export const desktopWays = (): string[] => pageFunctionsIn(sourceOf(PAGE_BRIDGE));
export const shellWays = (): string[] => unique([...shellIn(sourcesUnder("apps/desktop")), ...kindsIn("apps/web/src/ambient/types.ts", "AmbientAct", "kind").map((kind) => `ambient.act ${kind}`)]);
