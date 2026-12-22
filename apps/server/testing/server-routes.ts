import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SERVER = new URL("..", import.meta.url).pathname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "testing" || entry.name === "action-catalog" ? [] : sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.includes(".test.") && entry.name !== "companion-routes.ts" && !path.endsWith(join("device-bots", "policy.ts")) ? [path] : [];
  });
}

const escape = (text: string) => text.replace(/[.*+?^()|[\]\\{}$]/g, "\\$&");

export interface SourceRoute { shown: string; matches: RegExp }

/** Every public or internal route path the server's source names. */
export function serverRoutes(): SourceRoute[] {
  const found = new Map<string, RegExp>();
  for (const file of sourceFiles(SERVER)) {
    const text = readFileSync(file, "utf8");
    const constants = new Map([...text.matchAll(/const ([A-Z_][A-Z0-9_]*) = "(\/api\/[^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
    for (const m of text.matchAll(/["'`](?:(?:GET|POST|PUT|PATCH|DELETE) )?(\/api\/[^"'`\s?$]*)/g)) {
      const path = m[1]!;
      const after = text.slice(m.index + m[0].length);
      if (path.endsWith("/") && /^["'`]\.length/.test(after)) found.set(path, new RegExp(`^${escape(path)}[^/]+$`));
      if (path.endsWith("/") || after.startsWith("$")) continue;
      found.set(path, new RegExp(`^${escape(path)}$`));
    }
    for (const m of text.matchAll(/`(\$\{[A-Z_][A-Z0-9_]*\}[^`\s?]*|\/api\/[^`\s?]*)`/g)) {
      const path = m[1]!.replace(/^\$\{([A-Z_][A-Z0-9_]*)\}/, (whole, name: string) => constants.get(name) ?? whole).replace(/(?<!\/)\$\{[^}]+\}.*$/, "");
      if (!path.startsWith("/api/")) continue;
      found.set(path, new RegExp(`^${path.split(/\$\{[^}]+\}/).map(escape).join("[^/]+")}$`));
    }
    for (const m of text.matchAll(/\/(\^\\\/api\\\/(?:\\.|\[[^\]\n]*\]|[^/\\[\n])*\$)\/[a-z]*/g)) {
      found.set(m[1]!.slice(1, -1).replaceAll("\\/", "/"), new RegExp(m[1]!));
    }
  }
  return [...found].map(([shown, matches]) => ({ shown, matches }));
}

const SAMPLES: Record<string, string> = {
  accountId: "0123456789abcdef", address: "ada@example.com", app: "github", computerId: "0123456789ab", docId: "d_0123456789ab",
  flowId: "00000000-0000-4000-8000-000000000000", generation: "abcdefgh", handle: "0123456789abcdef0123456789abcdef", index: "0",
  packageId: "00000000-0000-4000-8000-000000000000", pageId: "abcdefghij0123456789", personId: "p_0123456789abcdefghijkl",
  platform: "telegram", requestId: "abcdefghijklmnop", step: "step-000001.jpg", taskKey: "PLA-1",
};
export const samplePath = (path: string) => path.replace(/:([A-Za-z]+)/g, (_, name: string) => SAMPLES[name] ?? "x1");
