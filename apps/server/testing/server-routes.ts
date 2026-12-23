import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const SERVER = new URL("..", import.meta.url).pathname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "testing" || entry.name === "action-catalog" ? [] : sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.includes(".test.") && entry.name !== "companion-routes.ts" && !["policy.ts", "answered-where-asked.ts"].some((name) => path.endsWith(join("device-bots", name))) ? [path] : [];
  });
}

const escape = (text: string) => text.replace(/[.*+?^()|[\]\\{}$]/g, "\\$&");

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Method = (typeof METHODS)[number];
export interface SourceRoute { shown: string; matches: RegExp; methods: readonly Method[] }

const NAMES_ROUTE = /["'`](?:(?:GET|POST|PUT|PATCH|DELETE) )?\/api\/|\\\/api\\\//;
const LINES_AFTER = 40;
const COMPARED = /method\)?\s*[!=]==?\s*(?:["'`][A-Z]+["'`]|\([^)]*\))|["'`][A-Z]+["'`]\s*[!=]==?\s*\(?[\w.]*method\b/;
const LISTED = /methods: \[[^\]]*\]|\[[^\]]*\]\.includes\([\w.]*method\b/;
const NAMED = /method: ["'`][A-Z]+["'`]|["'`](?:GET|POST|PUT|PATCH|DELETE) \/api\/|\bcase ["'`][A-Z]+["'`]/;
const METHOD_CHECKS = new RegExp([COMPARED, LISTED, NAMED].map((form) => form.source).join("|"), "g");
const methodsIn = (text: string) => [...text.matchAll(METHOD_CHECKS)].flatMap(([check]) => check.match(/\b[A-Z]+\b/g) ?? [])
  .filter((method): method is Method => METHODS.includes(method as Method));

function methodsAt(lines: readonly string[], at: number, followConstant = true): Method[] {
  const constant = /^\s*(?:export )?const (\w+) = /.exec(lines[at]!)?.[1];
  if (followConstant && constant) {
    const used = new RegExp(`\\b${constant}\\b`);
    return lines.flatMap((line, index) => (index !== at && used.test(line) ? methodsAt(lines, index, false) : []));
  }
  const same = methodsIn(lines[at]!);
  if (same.length) return same;
  const rest = lines.slice(at + 1, at + LINES_AFTER);
  const next = rest.findIndex((line) => NAMES_ROUTE.test(line));
  return methodsIn(rest.slice(0, next < 0 ? undefined : next).join("\n"));
}

const orEveryMethod = (seen: ReadonlySet<Method>): readonly Method[] => (seen.size ? [...seen] : METHODS);

export interface Source { file: string; text: string }
export const serverSources = (): Source[] => sourceFiles(SERVER).map((file) => ({ file: relative(SERVER, file), text: readFileSync(file, "utf8") }));

export function routesIn(sources: readonly Source[]): SourceRoute[] {
  const found = new Map<string, { matches: RegExp; methods: Set<Method> }>();
  for (const { text } of sources) {
    const lines = text.split("\n");
    const add = (shown: string, matches: RegExp, index: number) => {
      const methods = found.get(shown)?.methods ?? new Set<Method>();
      for (const method of methodsAt(lines, text.slice(0, index).split("\n").length - 1)) methods.add(method);
      found.set(shown, { matches, methods });
    };
    const constants = new Map([...text.matchAll(/const ([A-Z_][A-Z0-9_]*) = "(\/api\/[^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
    for (const m of text.matchAll(/["'`](?:(?:GET|POST|PUT|PATCH|DELETE) )?(\/api\/[^"'`\s?$]*)/g)) {
      const path = m[1]!;
      const after = text.slice(m.index + m[0].length);
      if (path.endsWith("/") && /^["'`]\.length/.test(after)) add(path, new RegExp(`^${escape(path)}[^/]+$`), m.index);
      if (path.endsWith("/") || after.startsWith("$")) continue;
      add(path, new RegExp(`^${escape(path)}$`), m.index);
    }
    for (const m of text.matchAll(/`(\$\{[A-Z_][A-Z0-9_]*\}[^`\s?]*|\/api\/[^`\s?]*)`/g)) {
      const path = m[1]!.replace(/^\$\{([A-Z_][A-Z0-9_]*)\}/, (whole, name: string) => constants.get(name) ?? whole).replace(/(?<!\/)\$\{[^}]+\}.*$/, "");
      if (!path.startsWith("/api/")) continue;
      add(path, new RegExp(`^${path.split(/\$\{[^}]+\}/).map(escape).join("[^/]+")}$`), m.index);
    }
    for (const m of text.matchAll(/\/(\^\\\/api\\\/(?:\\.|\[[^\]\n]*\]|[^/\\[\n])*\$)\/[a-z]*/g)) {
      add(m[1]!.slice(1, -1).replaceAll("\\/", "/"), new RegExp(m[1]!), m.index);
    }
  }
  return [...found].map(([shown, { matches, methods }]) => ({ shown, matches, methods: orEveryMethod(methods) }));
}

const ONLY_ALLOW_OR_REFUSE = new Set(["device-bots/moving-bots.ts", "device-move/move-routes.ts", "host/bot-access-gate.ts", "request-auth.ts"]);
const TAKES_NO_ROUTE_DECISION = new Set(["String", "setHeader", "test", "failure", "agentRpc"]);
const DECIDES_BY_ITS_OWN_ROUTES = new Set(["mcpSignInCards.route"]);
const METHOD_LISTS = /^(?:METHODS|methods|APP_RPC_METHODS)$/;
const WHERE = /\b(?:req|path|pathname|route)\b/;
const A_METHOD = /^["'`](?:GET|POST|PUT|PATCH|DELETE)["'`]$/;

function strippedOf(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) ? strippedOf(node.expression) : node;
}
const isMethod = (node: ts.Node): boolean => (ts.isIdentifier(node) && node.text === "method") || (ts.isPropertyAccessExpression(node) && node.name.text === "method");
function namesMethods(node: ts.Expression): boolean {
  const value = strippedOf(node);
  if (ts.isConditionalExpression(value)) return namesMethods(value.whenTrue) && namesMethods(value.whenFalse);
  return ts.isStringLiteralLike(value) || isMethod(value);
}
const COMPARISONS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);

function readable(use: ts.Expression): boolean {
  const { parent } = use;
  if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isNonNullExpression(parent)) return readable(parent);
  if (ts.isBinaryExpression(parent)) {
    const other = parent.left === use ? parent.right : parent.left;
    if (COMPARISONS.has(parent.operatorToken.kind)) return namesMethods(other);
    if (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return readable(parent);
    return parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && (parent.left === use || isMethod(parent.left));
  }
  if (ts.isPropertyAccessExpression(parent)) return parent.name.text === "toUpperCase" && ts.isCallExpression(parent.parent) && readable(parent.parent);
  if (ts.isVariableDeclaration(parent)) return parent.name.getText() === "method";
  if (ts.isPropertyAssignment(parent)) return parent.name.getText() === "method" || ts.isComputedPropertyName(parent.name);
  if (ts.isCallExpression(parent)) {
    const { expression: callee, arguments: given } = parent;
    if (ts.isPropertyAccessExpression(callee) && ["includes", "has"].includes(callee.name.text)) {
      const list = strippedOf(callee.expression);
      return ts.isArrayLiteralExpression(list) ? list.elements.every(namesMethods) : METHOD_LISTS.test((ts.isPropertyAccessExpression(list) ? list.name : list).getText());
    }
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
    if (TAKES_NO_ROUTE_DECISION.has(name) || DECIDES_BY_ITS_OWN_ROUTES.has(callee.getText())) return true;
    return given.some((one) => WHERE.test(one.getText())) && !given.some((one) => A_METHOD.test(one.getText()));
  }
  return ts.isTemplateSpan(parent) || ts.isPrefixUnaryExpression(parent) || ts.isTypeOfExpression(parent) || ts.isSwitchStatement(parent);
}

export function unreadableMethodChecks(sources: readonly Source[]): string[] {
  return sources.filter(({ file, text }) => NAMES_ROUTE.test(text) && !ONLY_ALLOW_OR_REFUSE.has(file)).flatMap(({ file, text }) => {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const lines: string[] = [];
    const visit = (node: ts.Node) => {
      const isUse = isMethod(node) && !(ts.isIdentifier(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node);
      const isName = "name" in node.parent && node.parent.name === node || ts.isBindingElement(node.parent) || ts.isShorthandPropertyAssignment(node.parent);
      if (isUse && !isName && !readable(node as ts.Expression)) lines.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.parent.getText().split("\n")[0]!.slice(0, 120)}`);
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(source, visit);
    return lines;
  });
}

export const serverRoutes = (): SourceRoute[] => routesIn(serverSources());

export function prefixesWithoutRoutes(sources: readonly Source[]): string[] {
  const routes = routesIn(sources);
  return sources.flatMap(({ file, text }) => [...text.matchAll(/startsWith\(["'`](\/api\/[^"'`]+)["'`]\)/g)]
    .filter(([, prefix]) => !routes.some(({ shown }) => shown.startsWith(prefix!))).map(([, prefix]) => `${file} ${prefix}`));
}

const SAMPLES: Record<string, string> = {
  accountId: "0123456789abcdef", address: "ada@example.com", app: "github", computerId: "0123456789ab", docId: "d_0123456789ab",
  flowId: "00000000-0000-4000-8000-000000000000", generation: "abcdefgh", handle: "0123456789abcdef0123456789abcdef", index: "0",
  packageId: "00000000-0000-4000-8000-000000000000", pageId: "abcdefghij0123456789", personId: "p_0123456789abcdefghijkl",
  platform: "telegram", requestId: "abcdefghijklmnop", skillId: "0123456789abcdef", step: "step-000001.jpg", taskKey: "PLA-1",
};
export const samplePath = (path: string) => path.replace(/:([A-Za-z]+)/g, (_, name: string) => SAMPLES[name] ?? "x1");
