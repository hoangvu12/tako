import ts from "typescript";

import { METHODS, routesIn, samplePath, serverSources, type Source, type SourceRoute } from "../server-routes.ts";
import { eachNode, sourcesUnder, unique, type Source as AnySource } from "./read-source.ts";

export interface Doable { method: string; path: string }

const LETS_THROUGH_OR_REFUSES = new Set(["device-bots/moving-bots.ts", "device-move/move-routes.ts", "host/bot-access-gate.ts", "host/team-private.ts", "request-auth.ts"]);
const FOR_BOTS_AND_TESTS = /^\/api\/(?:internal|testing)\//;

const takes = (route: SourceRoute, one: Doable) => route.matches.test(samplePath(one.path));

const WORDS = /\((?:\?:)?([a-z0-9][a-z0-9/-]*(?:\|[a-z0-9][a-z0-9/-]*)+)\)/;
const eachWord = (shown: string): string[] => {
  const words = WORDS.exec(shown);
  return words ? words[1]!.split("|").flatMap((word) => eachWord(shown.replace(words[0], word))) : [shown];
};
const pattern = (shown: string) => new RegExp(`^${shown}$`);

export function addressesIn<One extends Doable>(sources: readonly Source[], doable: readonly One[]): { counted: string[]; done: Map<string, One[]> } {
  const every = routesIn(sources.filter(({ file }) => !LETS_THROUGH_OR_REFUSES.has(file))).filter(({ shown }) => !FOR_BOTS_AND_TESTS.test(shown));
  const written = every.filter(({ shown }) => !shown.includes("${"));
  const onlyNamesOne = ({ shown }: SourceRoute) => shown.includes("${") && written.some((route) => route.matches.test(shown.replace(/\$\{[^}]+\}/g, "x1")));
  const done = new Map<string, One[]>();
  const counted: string[] = [];
  for (const route of every.filter((one) => !onlyNamesOne(one))) {
    const doing = doable.filter((one) => takes(route, one));
    if (route.methods.length === METHODS.length) { counted.push(`ANY ${route.shown}`); continue; }
    for (const method of route.methods) {
      const way = `${method} ${route.shown}`;
      const same = method === "GET" ? doing : doing.filter((one) => one.method === method);
      if (!same.length) { counted.push(way); continue; }
      for (const one of method === "GET" ? [route.shown] : eachWord(route.shown)) {
        const doingOne = one === route.shown ? same : same.filter(({ path }) => pattern(one).test(samplePath(path)));
        if (doingOne.length) done.set(`${method} ${one}`, doingOne);
        else counted.push(`${method} ${one}`);
      }
    }
  }
  return { counted: unique(counted), done };
}

export const apiWays = <One extends Doable>(doable: readonly One[]) => addressesIn(serverSources(), doable);

const REQUEST_PATH = /^(?:[\w!]+\.)*(?:path|pathname)$|^(?:route|requestPath)$/;
const SAME = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
const CONSTANT = /^[A-Z][A-Z0-9_]+$/;

function written(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node)) return node.text;
  return ts.isRegularExpressionLiteral(node) ? node.text.slice(1, node.text.lastIndexOf("/")).replaceAll("\\/", "/") : null;
}

export function otherAddressesIn(sources: readonly AnySource[]): string[] {
  const exported = new Map<string, string>();
  const own = new Map<string, Map<string, string>>();
  for (const source of sources) {
    const here = new Map<string, string>();
    eachNode(source, (node) => {
      if (!ts.isVariableDeclaration(node) || !node.initializer || !ts.isIdentifier(node.name) || !CONSTANT.test(node.name.text)) return;
      const value = written(node.initializer);
      if (value === null) return;
      here.set(node.name.text, value);
      if (node.parent.parent.getText().startsWith("export")) exported.set(node.name.text, value);
    });
    own.set(source.file, here);
  }
  const ways: string[] = [];
  for (const source of sources) {
    const read = (node: ts.Node | undefined): string | null => {
      if (!node) return null;
      return written(node) ?? own.get(source.file)!.get(node.getText()) ?? exported.get(node.getText()) ?? null;
    };
    const add = (value: string | null) => {
      if (value !== null && /^\^?\//.test(value) && !/^\^?\/api\//.test(value)) ways.push(`${value} in ${source.file.replace("apps/server/", "")}`);
    };
    eachNode(source, (node) => {
      if (ts.isBinaryExpression(node) && SAME.has(node.operatorToken.kind)) {
        if (REQUEST_PATH.test(node.left.getText())) add(read(node.right));
        if (REQUEST_PATH.test(node.right.getText())) add(read(node.left));
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const { expression: on, name } = node.expression;
        const [given] = node.arguments;
        if (["startsWith", "match"].includes(name.text) && REQUEST_PATH.test(on.getText())) add(read(given));
        if (["exec", "test"].includes(name.text) && given && REQUEST_PATH.test(given.getText())) add(read(on));
      }
    });
  }
  return unique(ways);
}

const ANSWERS_REQUESTS = /\bServerResponse\b|\bcreateServer\(|\bstatus: 40\d\b/;

export const otherWays = (): string[] => otherAddressesIn(sourcesUnder("apps/server").filter(({ text }) => ANSWERS_REQUESTS.test(text)));
