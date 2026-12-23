import { describe, expect, it } from "vite-plus/test";
import { classifyToolCall, isReportRoutine, minutesSaved, toolApp, type OutcomeCategory } from "./today-outcomes.ts";

const CASES: ReadonlyArray<[string, OutcomeCategory | null]> = [
  ["GMAIL_FETCH_EMAILS", "emailRead"],
  ["mcp__composio__GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", "emailRead"],
  ["GMAIL_LIST_THREADS", "emailRead"],
  ["GMAIL_ADD_LABEL_TO_EMAIL", "emailRead"],
  ["GMAIL_MOVE_TO_TRASH", "emailRead"],
  ["OUTLOOK_LIST_MESSAGES", "emailRead"],
  ["mcp__claude_ai_Gmail__search_threads", "emailRead"],
  ["GMAIL_GET_PROFILE", null],
  ["GMAIL_LIST_LABELS", null],
  ["GMAIL_LIST_DRAFTS", null],
  ["GMAIL_CREATE_EMAIL_DRAFT", "draft"],
  ["OUTLOOK_CREATE_DRAFT_REPLY", "draft"],
  ["mcp__claude_ai_Gmail__create_draft", "draft"],
  ["GMAIL_SEND_DRAFT", "emailSent"],
  ["GMAIL_SEND_EMAIL", "emailSent"],
  ["GMAIL_REPLY_TO_THREAD", "emailSent"],
  ["OUTLOOK_SEND_EMAIL", "emailSent"],
  ["HUBSPOT_SEND_EMAIL", "emailSent"],
  ["SLACK_SEND_MESSAGE", "message"],
  ["SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL", "message"],
  ["SLACK_CHAT_POST_MESSAGE", "message"],
  ["WHATSAPP_SEND_MESSAGE", "message"],
  ["TELEGRAM_SEND_MESSAGE", "message"],
  ["MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE", "message"],
  ["TWITTER_CREATION_OF_A_POST", "message"],
  ["LINKEDIN_CREATE_LINKED_IN_POST", "message"],
  ["SLACK_FETCH_CONVERSATION_HISTORY", null],
  ["NOTION_CREATE_PAGE", "doc"],
  ["NOTION_APPEND_BLOCK_CHILDREN", "doc"],
  ["GOOGLEDOCS_CREATE_DOCUMENT", "doc"],
  ["GOOGLESHEETS_BATCH_UPDATE", "doc"],
  ["WORDPRESS_CREATE_POST", "doc"],
  ["mcp__notion__notion-create-pages", "doc"],
  ["NOTION_QUERY_DATABASE", null],
  ["GOOGLESHEETS_BATCH_GET", null],
  ["HUBSPOT_CREATE_CONTACT", "lead"],
  ["SALESFORCE_CREATE_LEAD", "lead"],
  ["PIPEDRIVE_ADD_A_PERSON", "lead"],
  ["APOLLO_PEOPLE_SEARCH", "lead"],
  ["HUNTER_EMAIL_FINDER", "lead"],
  ["mcp__composio__HIGHLEVEL_CREATE_CONTACT", "lead"],
  ["HUBSPOT_LIST_CONTACTS", null],
  ["STRIPE_CREATE_REFUND", "other"],
  ["GOOGLECALENDAR_CREATE_EVENT", "other"],
  ["GITHUB_CREATE_AN_ISSUE", "other"],
  ["GOOGLECALENDAR_FIND_EVENT", null],
  ["mcp__apps__find_app_actions", null],
  ["mcp__apps__gmail_search_emails", "emailRead"],
  ["apps_gmail_create_draft", "draft"],
  ["googlecalendar.list_events", null],
  ["mcp__apps__connect_apps", null],
  ["Bash", null],
  ["Read", null],
  ["WebSearch", null],
  ["git status", null],
  ["mcp__computer__screenshot", null],
  ["mcp__device__mac_exec", null],
  ["error: Your ChatGPT sign-in has expired", null],
];

describe("the outcome a finished tool call counts as", () => {
  it.each(CASES)("%s", (name, expected) => {
    expect(classifyToolCall(name)).toEqual(expected ? [expected] : []);
  });

  const RUNS: ReadonlyArray<[string, string, OutcomeCategory | null]> = [
    ["gmail", "gmail_send_email", "emailSent"], ["gmail", "gmail_search_email", "emailRead"], ["googlecalendar", "google_calendar_list_events", null],
    ["googlesheets", "insert_row", "doc"], ["slack", "send_channel_message", "message"], ["hubspot", "create-contact", "lead"], ["github", "github_create_issue", "other"],
  ];
  it.each(RUNS)("an action run in %s: %s", (app, action, expected) => {
    const input = JSON.stringify({ app, action, input: { text: "Hi" } }, null, 2);
    for (const name of ["mcp__apps__run_app_action", "apps_run_app_action", "run_app_action"]) {
      expect(classifyToolCall(name, input)).toEqual(expected ? [expected] : []);
      expect(toolApp(name, input)).toBe(app.toUpperCase());
    }
  });

  it("reads the action of a preview cut short by its own fields, and counts a call it cannot read once", () => {
    const cut = `{\n  "app": "slack",\n  "input": {\n    "action": "trash"\n  },\n  "action": "send_channel_message",\n  "account": "Week${"x".repeat(40)}\n[… preview shortened]`;
    expect(classifyToolCall("mcp__apps__run_app_action", cut)).toEqual(["message"]);
    expect(classifyToolCall("mcp__apps__run_app_action")).toEqual(["other"]);
  });

  it("names the app a tool belongs to", () => {
    expect(toolApp("mcp__composio__GMAIL_SEND_EMAIL")).toBe("GMAIL");
    expect(toolApp("mcp__claude_ai_Google_Drive__search_files")).toBe("GOOGLEDRIVE");
    expect(toolApp("Bash")).toBeUndefined();
    expect(toolApp("mcp__apps__find_app_actions")).toBeUndefined();
  });
});

describe("reports and the time-saved estimate", () => {
  it.each([["Morning briefing", true], ["Weekly sales report", true], ["Inbox digest", true], ["KPI roundup", true], ["Inbox sweep", false], ["Update CRM", false]] as const)(
    "%s is a report: %s", (name, report) => expect(isReportRoutine(name)).toBe(report));

  it("adds the minutes each outcome stands for", () => {
    expect(minutesSaved({})).toBe(0);
    expect(minutesSaved({ emailRead: 10, draft: 2, emailSent: 3, message: 1, doc: 1, report: 1, lead: 4, other: 5 })).toBe(20 + 10 + 12 + 2 + 10 + 15 + 12 + 5);
  });
});
