import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
const methodsIn = (text: string) => [
  ...[...text.matchAll(/method\)?\s*[!=]==\s*"([A-Z]+)"|method: "([A-Z]+)"|["'`](GET|POST|PUT|PATCH|DELETE) \/api\//g)].map((m) => m[1] ?? m[2] ?? m[3]!),
  ...[...text.matchAll(/methods: \[([^\]]*)\]/g)].flatMap((m) => m[1]!.match(/[A-Z]+/g) ?? []),
].filter((method): method is Method => METHODS.includes(method as Method));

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

export function serverRoutes(): SourceRoute[] {
  const found = new Map<string, { matches: RegExp; methods: Set<Method> }>();
  for (const file of sourceFiles(SERVER)) {
    const text = readFileSync(file, "utf8");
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

const SAMPLES: Record<string, string> = {
  accountId: "0123456789abcdef", address: "ada@example.com", app: "github", computerId: "0123456789ab", docId: "d_0123456789ab",
  flowId: "00000000-0000-4000-8000-000000000000", generation: "abcdefgh", handle: "0123456789abcdef0123456789abcdef", index: "0",
  packageId: "00000000-0000-4000-8000-000000000000", pageId: "abcdefghij0123456789", personId: "p_0123456789abcdefghijkl",
  platform: "telegram", requestId: "abcdefghijklmnop", step: "step-000001.jpg", taskKey: "PLA-1",
};
export const samplePath = (path: string) => path.replace(/:([A-Za-z]+)/g, (_, name: string) => SAMPLES[name] ?? "x1");
