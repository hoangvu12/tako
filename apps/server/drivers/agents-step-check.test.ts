import { describe, expect, it } from "vite-plus/test";

import { ACTION_KINDS, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import { BOT_TOOL_KINDS, KINDS_BY_CALL } from "../../../packages/shared/kinds-of.ts";
import { OWN_TOOL_STEP_PATH } from "../permissions/own-tool.ts";
import { callTool, type ToolCallContext } from "./agents-call.ts";
import type { HarnessRequest } from "./agents-client.ts";
import { decidedBeforeItsFirstChange, ROUTES_THAT_DECIDE } from "./agents-step-check.ts";

const REFUSAL = "Tako did not do this: the person said no.";
const isChecked = (kind: ActionKind | "by what it calls") => kind !== "by what it calls" && ACTION_KINDS[kind].asks === "checked";

const CHECKED_CALLS = [
  ...Object.entries(BOT_TOOL_KINDS).filter(([, kind]) => isChecked(kind)).map(([tool]) => tool),
  ...Object.entries(KINDS_BY_CALL).filter(([tool]) => Object.hasOwn(BOT_TOOL_KINDS, tool))
    .flatMap(([tool, { kinds }]) => Object.entries(kinds).filter(([, kind]) => isChecked(kind)).map(([does]) => `${tool} ${does}`)),
];

const ARGUMENTS: Record<string, Record<string, unknown>> = {
  delete_design: { design_id: "d-1" },
  start_thread: { title: "Report", message: "Write the report.", request_key: "k-1" },
  vm_exec: { command: "ls" },
  create_bot: { name: "Pixel", role: "Draws logos.", instructions: "Draw logos." },
  propose_team_setup: { reason: "A team", members: [{ name: "Pixel", instructions: "Draw logos." }] },
  propose_bot_deletion: { bot_id: "b-2", reason: "Not used" },
  use_secret: { name: "OPENAI_API_KEY" },
  fill_login: { login: "example.com" },
  research_call: { provider: "p", endpoint: "e", arguments: {} },
  connect_ai_key: { provider: "openai", place: "OPENAI_API_KEY" },
  run_command: { computer: "Laptop", command: "ls" },
  delete_trigger: { trigger_id: "t-1" },
  propose_profile: { description: "Draws logos." },
  skill_manage: { action: "create", name: "logos", source: "conversation", skill_md: "---\nname: logos\ndescription: Draws logos.\n---\nDraw it." },
  "manage_bot_skills add": { action: "add", name: "logos" },
  "manage_bot_skills enable": { action: "enable", name: "logos" },
  "manage_bot_skills disable": { action: "disable", name: "logos" },
  "manage_bot_skills remove": { action: "remove", name: "logos" },
  "chat_app_bots connect": { action: "connect", app: "telegram" },
  "chat_app_bots allow": { action: "allow", app: "telegram", code: "123456" },
  "chat_app_bots remove_access": { action: "remove_access", app: "telegram", person: "1" },
  "chat_app_bots disconnect": { action: "disconnect", app: "telegram" },
  "trigger create": { action: "create", when: "webhook", name: "Leads", instructions: "Add the lead to the sheet." },
  "trigger update": { action: "update", trigger_id: "t-1", name: "Inbox" },
  "trigger resume": { action: "resume", trigger_id: "t-1" },
  "trigger run_now": { action: "run_now", trigger_id: "t-1" },
  "trigger again": { action: "again", trigger_id: "t-1", in_minutes: 5 },
  "memory_update forget": { action: "forget", id: "m-1" },
  "background_job start": { action: "start", command: "sleep 1", name: "wait" },
  "mcp_server add": { action: "add", name: "docs", url: "https://docs.example.com/mcp" },
  "mcp_server update": { action: "update", name: "docs", url: "https://docs.example.com/mcp" },
  "mcp_server enable": { action: "enable", name: "docs" },
  "mcp_server remove": { action: "remove", name: "docs" },
  "mcp_server restart": { action: "restart", name: "docs" },
  "mcp_server sign_out": { action: "sign_out", name: "docs" },
};

function harness(refuses: boolean) {
  const changes: { path: string; body: unknown }[] = [];
  const apiResponse = async (path: string, init: HarnessRequest = {}) => {
    if ((init.method ?? "GET") === "GET") return { ok: true, status: 200, body: {} };
    changes.push({ path, body: JSON.parse(String(init.body)) });
    return refuses ? { ok: false, status: 403, body: { error: REFUSAL } } : { ok: true, status: 200, body: {} };
  };
  const api = async (path: string, init: HarnessRequest = {}) => {
    const { ok, body } = await apiResponse(path, init);
    if (!ok) throw new Error(REFUSAL);
    return body;
  };
  return { changes, context: { botId: "scout", threadId: "thread-1", depth: 0, externalRuntime: false, client: { api, apiResponse } } as unknown as ToolCallContext };
}

describe("a bot's own tool whose table row says it is checked", () => {
  it.each(CHECKED_CALLS)("%s changes nothing before the step is decided", async (call) => {
    const { changes, context } = harness(true);
    const answer = await callTool(call.split(" ")[0]!, ARGUMENTS[call] ?? {}, context).catch((error: Error) => ({ isError: true, text: error.message }));
    expect(changes, answer.text).not.toEqual([]);
    expect(changes.filter(({ path }) => path !== OWN_TOOL_STEP_PATH && !ROUTES_THAT_DECIDE.has(path))).toEqual([]);
    expect(answer).toMatchObject({ isError: true, text: expect.stringContaining(REFUSAL) });
  });

  it("asks once for a call that makes several changes, with what the bot passed", async () => {
    const { changes, context } = harness(false), { client } = decidedBeforeItsFirstChange("delete_trigger", { trigger_id: "t-1" }, context);
    await client.api("/api/internal/first", { method: "POST", body: "{}" });
    await client.apiResponse("/api/internal/second", { method: "POST", body: "{}" });
    expect(changes).toEqual([
      { path: OWN_TOOL_STEP_PATH, body: { tool: "delete_trigger", arguments: { trigger_id: "t-1" } } },
      { path: "/api/internal/first", body: {} },
      { path: "/api/internal/second", body: {} },
    ]);
  });
});
