import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

import { isRecord } from "../../../../packages/shared/json.ts";
import { withoutJsonComments, withoutTrailingCommas } from "../../setup-import.ts";

type Env = Record<string, string | undefined>;
type Fields = Record<string, unknown>;
export type OpenCodeConfig = { permission: Fields; agent: Record<string, Fields>; mode: Record<string, Fields>; command: Record<string, Fields> };

export function opencodeConfigDir(env: Record<string, string | undefined>): string {
  const home = env.HOME || env.USERPROFILE || homedir();
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode");
}

function readText(path: string): string | undefined {
  try { return readFileSync(path, "utf8"); } catch { return undefined; }
}

function parseJsonc(text: string | undefined): unknown {
  try { return JSON.parse(withoutTrailingCommas(withoutJsonComments(text ?? ""))); } catch { return undefined; }
}

function merged(under: Fields, over: Fields): Fields {
  const result = { ...under };
  for (const [key, value] of Object.entries(over)) {
    const below = result[key];
    result[key] = isRecord(below) && isRecord(value) ? merged(below, value) : value;
  }
  return result;
}

const everyTool = (permission: unknown): Fields =>
  typeof permission === "string" ? { "*": permission } : isRecord(permission) ? permission : {};

const FILE_TOOLS = ["write", "edit", "patch"];
const toolSwitches = (tools: unknown): Fields => Object.fromEntries(Object.entries(isRecord(tools) ? tools : {})
  .map(([tool, enabled]) => [FILE_TOOLS.includes(tool) ? "edit" : tool, enabled ? "allow" : "deny"]));

const withRules = (agents: unknown): Record<string, Fields> => Object.fromEntries(Object.entries(isRecord(agents) ? agents : {})
  .flatMap(([name, agent]) => isRecord(agent) ? [[name, { ...agent, permission: { ...toolSwitches(agent.tools), ...everyTool(agent.permission) } }]] : []));

function markdownEntries(folder: string, kinds: readonly string[], body: "prompt" | "template"): Record<string, Fields> {
  const entries: Record<string, Fields> = {};
  for (const kind of kinds) {
    const root = join(folder, kind);
    if (!existsSync(root)) continue;
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      const text = file.endsWith(".md") ? readText(join(root, file)) : undefined;
      if (text === undefined) continue;
      const [, header, content] = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(text) ?? [undefined, "", text];
      let fields: unknown;
      try { fields = parseYaml(header!); } catch { continue; }
      entries[file.slice(0, -".md".length).replaceAll("\\", "/")] = { ...isRecord(fields) ? fields : {}, [body]: content!.trim() };
    }
  }
  return entries;
}

function managedConfigDir(): string {
  if (process.platform === "darwin") return "/Library/Application Support/opencode";
  return process.platform === "win32" ? join(process.env.ProgramData || "C:\\ProgramData", "opencode") : "/etc/opencode";
}

/** What the person's own files tell OpenCode, in the order OpenCode 1 merges them:
 * https://github.com/sst/opencode/blob/v1.19.6/packages/opencode/src/config/config.ts */
export function ownOpenCodeConfig(env: Env, cwd: string): OpenCodeConfig {
  let config: Fields = {}, tools: Fields = {};
  const add = (value: unknown) => {
    if (!isRecord(value)) return;
    tools = { ...tools, ...toolSwitches(value.tools) };
    config = merged(config, {
      permission: everyTool(value.permission), agent: withRules(value.agent), mode: withRules(value.mode), command: isRecord(value.command) ? value.command : {},
    });
  };
  const addFiles = (folder: string, names = ["opencode.json", "opencode.jsonc"]) => { for (const name of names) add(parseJsonc(readText(join(folder, name)))); };
  const addMarkdown = (folder: string) => add({
    command: markdownEntries(folder, ["command", "commands"], "template"),
    agent: { ...markdownEntries(folder, ["agent", "agents"], "prompt"), ...markdownEntries(folder, ["mode", "modes"], "prompt") },
  });

  const global = opencodeConfigDir(env), projectFolders: string[] = [];
  addFiles(global, ["config.json", "opencode.json", "opencode.jsonc"]);
  if (env.OPENCODE_CONFIG) add(parseJsonc(readText(env.OPENCODE_CONFIG)));
  if (env.OPENCODE_DISABLE_PROJECT_CONFIG !== "1") {
    for (let folder = resolve(cwd); ; folder = dirname(folder)) {
      projectFolders.push(folder);
      if (existsSync(join(folder, ".git")) || dirname(folder) === folder) break;
    }
  }
  for (const folder of [...projectFolders].reverse()) addFiles(folder);
  addMarkdown(global);
  const home = env.HOME || env.USERPROFILE || homedir();
  for (const folder of new Set([...projectFolders.map((project) => join(project, ".opencode")), join(home, ".opencode"), ...(env.OPENCODE_CONFIG_DIR ? [env.OPENCODE_CONFIG_DIR] : [])])) {
    addFiles(folder);
    addMarkdown(folder);
  }
  add(parseJsonc(env.OPENCODE_CONFIG_CONTENT));
  addFiles(managedConfigDir());
  add({ permission: parseJsonc(env.OPENCODE_PERMISSION) });
  return { ...config, permission: merged(tools, isRecord(config.permission) ? config.permission : {}) } as OpenCodeConfig;
}
