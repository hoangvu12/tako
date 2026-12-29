import { describe, expect, it } from "vite-plus/test";
import { toolStepLabel } from "./tool-step-label";

describe("toolStepLabel", () => {
  it.each([
    [{ name: "Bash", summary: "pnpm test" }, "Run a command"],
    [{ name: "pwd", summary: "pwd" }, "Run a command"],
    [{ name: "Read" }, "Read a file"],
    [{ name: "schedule" }, "Waiting for a background task"],
    [{ name: "Run schedule" }, "Waiting for a background task"],
    [{ name: "manage_task" }, "Checking a background task"],
    [{ name: "Run manage_task" }, "Checking a background task"],
    [{ name: "Run another tool" }, "Run another tool"],
    [{ name: "Run command_status" }, "Checking a background task"],
    [{ name: "Run invoke_subagent" }, "Hand a task to a helper"],
    [{ name: "Run send_message" }, "Send message"],
    [{ name: "Run manage_inbox" }, "Manage inbox"],
    [{ name: "Run tests" }, "Run tests"],
    [{ name: "WebSearch" }, "Search the web"],
    [{ name: "mcp__tako__computer_batch" }, "Use the screen"],
    [{ name: "mcp__tako__screenshot" }, "Look at the screen"],
    [{ name: "mcp__browser__control", input: '{"steps":[{"do":"press","name":"Save"}]}' }, "Use the browser"],
    [{ name: "mcp__browser__control", input: '{"window":"Game house","steps":[{"do":"press","name":"Play"}]}' }, "Use the screen"],
    [{ name: "mcp__browser__control", input: '{"job":{"name":"start-game"}}' }, "Use a job it knows"],
    [{ name: "mcp__browser__control", input: '{"learn":{"title":"Start a game"}}' }, "Learn a job"],
    [{ name: "mcp__browser__control" }, "Use the screen"],
    [{ name: "Run control" }, "Use the screen"],
    [{ name: "browser_control", input: '{"steps":[]}' }, "Use the browser"],
    [{ name: "mcp__claude_ai_Gmail__list_bots" }, "Check the team"],
    [{ name: "mcp__agents__trigger" }, "Manage automations"],
    [{ name: "mcp__agents__show_html", input: '{"html":"<p>Hi</p>","title":"Hi"}' }, "Show a page"],
    [{ name: "mcp__agents__show_html", input: '{"check":true,"html":"<p>Hi, this is cut' }, "Check a page before showing it"],
    [{ name: "mcp__agents__trigger_info" }, "Check automations"],
    [{ name: "agent_browser_click" }, "Use the browser"],
    [{ name: "GITHUB_GET_A_COMMIT" }, "Get a commit"],
    [{ name: "mcp__apps__run_app_action", input: '{"app":"linear","action":"linear_create_comment"}' }, "Linear: Create comment"],
    [{ name: "mcp__apps__run_app_action", input: '{"app":"lin' }, "Use an app"],
    [{ name: "mcp__apps__find_app_actions" }, "Look up what an app can do"],
    [{ name: "mcp__notes__query_database" }, "Query database"],
    [{ name: "NotebookRead" }, "Notebook read"],
    [{ name: "mcp__agents__web_search_many" }, "Search the web"],
    [{ name: "agents_web_search_many" }, "Search the web"],
    [{ name: "agents_vm_exec" }, "Run a command"],
    [{ name: "mcp__agents__coordinate_bots" }, "Ask a teammate"],
    [{ name: "mcp__agents__session_search" }, "Search past chats"],
    [{ name: "mcp__agents__memory_update" }, "Update memory"],
    [{ name: "mcp__agents__recall_memory" }, "Recalling memory"],
    [{ name: "mcp__agents__vault_contact", input: '{"action":"lookup","name":"sister","field":"phone"}' }, "Looking up a contact"],
    [{ name: "agents_vault_contact", input: '{"action":"save","name":"Asha"}' }, "Saving a contact"],
    [{ name: "mcp__agents__tell_me_about" }, "Saving what to tell you about"],
    [{ name: "mcp__agents__keep_track" }, "Keeping track of something for you"],
    [{ name: "mcp__agents__attach_file" }, "Attach a file"],
    [{ name: "mcp__agents__x_search" }, "Search X"],
    [{ name: "agents_read_file" }, "Read a file"],
    [{ name: "tool" }, "Use a tool"],
    [{ name: "mcp__agents__mcp_server", label: "removed MCP server linear" }, "removed MCP server linear"],
  ])("names %o as %s", (tool, label) => {
    expect(toolStepLabel(tool)).toBe(label);
  });

  it("names a command-titled chip as a command, not by its command line", () => {
    expect(toolStepLabel({ name: "ls -la /Users/sam/project", summary: "ls -la /Users/sam/project" })).toBe("Run a command");
  });

  it("says whose own account a step used, after what it did", () => {
    const whose = { person: "Ada", app: "Notion" };
    expect(toolStepLabel({ name: "mcp__own_apps__NOTION_SEARCH_NOTION_PAGE", whose })).toBe(`${toolStepLabel({ name: "mcp__own_apps__NOTION_SEARCH_NOTION_PAGE" })} · Using Ada's Notion`);
    expect(toolStepLabel({ name: "mcp__mail__read_inbox", whose: { person: "Ada", app: "mail" } })).toBe("Read inbox · Using Ada's mail");
    expect(toolStepLabel({ name: "Bash", summary: "ls", whose })).toBe("Run a command · Using Ada's Notion");
  });

  it("keeps a line the server already wrote in words", () => {
    expect(toolStepLabel({ name: "Messaged @Ada" })).toBe("Messaged @Ada");
    expect(toolStepLabel({ name: "send failed — the sending bot no longer exists" })).toBe("send failed — the sending bot no longer exists");
  });
});
