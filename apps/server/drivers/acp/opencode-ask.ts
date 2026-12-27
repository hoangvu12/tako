import { dirname } from "node:path";

import { isRecord } from "../../../../packages/shared/json.ts";
import { SPAWNED_PROXIES } from "../../proxy-paths.ts";
import { ownOpenCodeConfig } from "./opencode-own-config.ts";
import { editOpenCodeConfigContent } from "./opencode-typed-model.ts";

type Rules = Record<string, unknown>;

/** OpenCode 2 leaves the input out of a question with no tool call behind it: the title is then the
 * whole command and the location its folder: https://github.com/sst/opencode/blob/v2.6.7/packages/cli/src/acp/permission.ts
 * https://github.com/sst/opencode/blob/v2.6.7/packages/cli/src/acp/tool.ts */
export const openCodeQuestion = (toolCall: any): any => toolCall.kind === "execute" && !toolCall.rawInput
  ? { ...toolCall, rawInput: { command: toolCall.title, cwd: toolCall.locations?.[0]?.path } }
  : toolCall;

const covers = (pattern: string, tool: string): boolean =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replaceAll("?", ".")}$`).test(tool);

const askInstead = (rule: unknown): unknown => isRecord(rule)
  ? Object.fromEntries(Object.entries(rule).map(([pattern, effect]) => [pattern, askInstead(effect)]))
  : rule === "allow" ? "ask" : rule;

/** OpenCode 1 goes by the last rule that matches, and an object names a tool once:
 * https://github.com/sst/opencode/blob/v1.19.6/packages/opencode/src/permission/index.ts */
const laterNameFor = (tool: string, index: number): string => `${tool}${"*".repeat(index + 3)}`;

/** OpenCode 1 answers its editor only about the chat's own session, so a helper's question would wait forever:
 * https://github.com/sst/opencode/blob/v1.19.6/packages/opencode/src/acp/permission.ts */
const NO_HELPERS = ["task", "deny"] as const;

function askingRules(own: Rules, first: Rules = {}): Rules {
  const repeated = ["bash", "edit"].flatMap((tool) => [
    ...(tool in first ? [[tool, first[tool]] as const] : []),
    ...Object.entries(own).filter(([pattern]) => covers(pattern, tool)).map(([, rule]) => [tool, askInstead(rule)] as const),
  ]);
  return Object.fromEntries([...repeated, NO_HELPERS].map(([tool, rule], index) => [laterNameFor(tool, index), rule]));
}

/** https://github.com/sst/opencode/blob/v1.19.6/packages/opencode/src/agent/agent.ts */
const PLAN_EDITS: Rules = { edit: { "*": "deny", ".opencode/plans/*.md": "ask" } };

const REVIEW = {
  description: "review changes [commit|branch|pr], defaults to uncommitted",
  template: "Review code changes and report the bugs you are sure of, each with its file, line and the case that breaks. Change nothing.\n\n"
    + "What to review: $ARGUMENTS\n\nWith nothing named, review the uncommitted changes, new files included. A commit, a branch or a pull request can be named instead. "
    + "Read the changed files in full before you judge a change.",
};

export function askBeforeOpenCodeSteps(env: Record<string, string | undefined>, cwd: string): void {
  const own = ownOpenCodeConfig(env, cwd);
  const planEdits = Object.keys(own.permission).some((pattern) => covers(pattern, "edit")) ? {} : PLAN_EDITS;
  const asking = (agents: Record<string, Rules>, sent: unknown) => {
    const already = isRecord(sent) ? sent : {};
    return { ...already, ...Object.fromEntries(Object.entries(agents).map(([name, { permission }]) => {
      const agent = isRecord(already[name]) ? already[name] : {}, rules = isRecord(permission) ? permission : {};
      return [name, { ...agent, permission: { ...isRecord(agent.permission) ? agent.permission : {}, ...askingRules(rules, name === "plan" ? planEdits : {}) } }];
    })) };
  };
  const helperCommands = Object.entries({ review: { subtask: true, ...REVIEW }, ...own.command }).filter(([, command]) => command.subtask || "agent" in command);
  env.OPENCODE_PERMISSION = JSON.stringify({ ...own.permission, ...askingRules(own.permission, { bash: "ask", edit: "ask" }) });
  const openCode2Plugin = dirname(SPAWNED_PROXIES.openCodeSteps);
  editOpenCodeConfigContent(env, (config) => ({
    ...config,
    agent: asking({ plan: {}, ...own.agent }, config.agent),
    mode: asking(own.mode, config.mode),
    command: { ...isRecord(config.command) ? config.command : {}, ...Object.fromEntries(helperCommands.map(([name, command]) => [name, { ...command, subtask: false }])) },
    plugins: [...Array.isArray(config.plugins) ? config.plugins : [], openCode2Plugin],
    // OpenCode 1 otherwise ends the turn on a no and says nothing:
    // https://github.com/sst/opencode/blob/v1.19.6/packages/opencode/src/session/processor.ts
    experimental: { ...isRecord(config.experimental) ? config.experimental : {}, continue_loop_on_deny: true },
  }));
}
