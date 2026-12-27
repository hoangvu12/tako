import type { AppActionListing, AppListing, AppWayIn, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AppAccountChange, AppAccounts } from "../app-accounts/contract.ts";
import { AppAccountError } from "../app-accounts/errors.ts";
import type { AppActions, AppRun, AppRunResult } from "../app-actions/contract.ts";

const action = (name: string, effect: AppActionListing["effect"], label = name.replace(/[_-]+/g, " "), raw?: true): AppActionListing =>
  ({ name, label, about: label, effect, ...(raw ? { raw } : {}) });

const CATALOG: Record<string, { label: string; categories?: string[]; ways?: AppWayIn[]; actions: AppActionListing[] }> = {
  gmail: { label: "Gmail", actions: [
    action("gmail_search_email", "read"), action("gmail_list_threads", "read"), action("gmail_get_message", "read"), action("gmail_get_thread", "read"), action("gmail_get_profile", "read"),
    action("gmail_list_drafts", "read"), action("gmail_get_draft", "read"), action("gmail_create_draft", "write"), action("gmail_update_draft", "write"),
    action("gmail_send_draft", "write"), action("gmail_send_email", "write"), action("gmail_add_label", "write"), action("custom_api_call", "write", "Custom API Call", true),
  ] },
  googlecalendar: { label: "Google Calendar", actions: [
    action("google_calendar_list_events", "read"), action("google_calendar_list_calendars", "read"), action("google_calendar_create_event", "write"), action("google_calendar_delete_event", "delete"),
    action("custom_api_call", "write", "Custom API Call", true),
  ] },
  googlesheets: { label: "Google Sheets", actions: [action("sheets_get_next_rows", "read", "Get Next Rows"), action("sheets_scrape", "read", "Scrape"), action("sheets_add_row", "write", "Add Row"), action("custom_api_call", "write", "Custom API Call", true)] },
  slack: { label: "Slack", actions: [action("get_channels", "read", "List Channels"), action("send_channel_message", "write", "Send Message To A Channel"), action("slack_post_message", "write", "Post Message"), action("custom_api_call", "write", "Custom API Call", true)] },
  googledrive: { label: "Google Drive", actions: [
    action("drive_get_file", "read", "Get File or Folder"), action("drive_set_public_access", "write", "Set Public Access"), action("drive_share_file", "write", "Share File with User"), action("drive_trash_file", "delete", "Trash File"),
  ] },
  notes: { label: "Notes", actions: [
    action("find_note", "read", "Find Note"), action("find_or_create_note", "write", "Find or Create Note"), action("addNote", "write", "Add Note"), action("delete_note", "delete", "Delete Note"),
    action("custom_api_call", "write", "Custom API Call", true),
  ] },
  till: { label: "Till", actions: [action("create_payment", "write", "Create Payment"), action("custom_api_call", "write", "Custom API Call", true)] },
  headlines: { label: "Headlines", ways: [{ kind: "none" }], actions: [action("get_headlines", "read", "Get Headlines"), action("post_headline", "write", "Add Headline")] },
  imap: { label: "IMAP", ways: [{ kind: "key", fields: [] }], actions: [action("find_message", "read", "Find Message")] },
  phone: { label: "Phone", actions: [action("makePhoneCall", "write", "Make Phone Call"), action("custom_api_call", "write", "Custom API Call", true)] },
  shop: { label: "Shop", categories: ["COMMERCE", "PAYMENT_PROCESSING"], actions: [action("get_order", "read", "Get Order"), action("create_payment", "write", "Create Payment"), action("custom_api_call", "write", "Custom API Call", true)] },
};

export function appsForTests(answer: (run: AppRun) => AppRunResult | Promise<AppRunResult> = () => ({ ok: true, output: { done: true }, files: [] })) {
  const ran: AppRun[] = [];
  const versions: Record<string, string> = Object.fromEntries(Object.keys(CATALOG).map((id) => [id, "1.0.0"]));
  const actions: AppActions = {
    apps: () => Object.entries(CATALOG).map(([id, app]): AppListing => ({ id, label: app.label, about: app.label, categories: app.categories ?? [], logo: "", ways: app.ways ?? [{ kind: "sign-in", fields: [] }], actions: app.actions.length })),
    actions: (app) => CATALOG[app]?.actions ?? [],
    events: () => [],
    findEvents: () => [],
    describeEvent: async () => ({}),
    runEvent: async () => ({ ok: true, items: [], memory: {} }),
    version: (app) => versions[app],
    signInSpec: () => undefined,
    accessFor: () => ({}),
    find: (words, apps) => Object.entries(CATALOG).filter(([id]) => !apps || apps.includes(id))
      .flatMap(([app, entry]) => entry.actions.filter((one) => words.toLowerCase().split(/\s+/).some((word) => one.label.toLowerCase().includes(word))).map((one) => ({ app, action: one }))),
    describe: async (app, name) => ({ type: "object", properties: { [`${app}-${name}`]: { type: "string" } } }),
    choices: async () => [{ label: "General", value: "C1" }],
    check: async () => ({ ok: true }),
    async run(run) {
      try { run.beforeStart?.(); }
      catch (error) { return { ok: false, why: "not-started", message: (error as Error).message }; }
      ran.push(run);
      return answer(run);
    },
  };
  return { actions, ran, versions };
}

export const account = (id: string, app: string, extra: Partial<ConnectedAccount> = {}): ConnectedAccount =>
  ({ id, app, label: id, way: "sign-in", connectedAt: 1, ...extra });

export function accountsForTests(start: ConnectedAccount[]) {
  let held = start;
  const renewed: string[] = [];
  const listeners = new Set<(change: AppAccountChange) => void>();
  const unused = () => Promise.reject(new Error("not part of this test"));
  const accounts: AppAccounts = {
    list: async () => held,
    async access(app, id, options) {
      const found = held.find((one) => one.id === id && one.app === app);
      if (!found) throw new AppAccountError("gone");
      if (found.needsReconnect) throw new AppAccountError("needs-reconnect");
      if (options?.refused) renewed.push(id);
      return { access: { token: `${id}-${renewed.length}` }, connectedAt: found.connectedAt };
    },
    connectWithKey: unused, startSignIn: unused, finishSignIn: unused, signIn: unused, disconnect: unused,
    onChange: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  return {
    accounts, renewed,
    set(next: ConnectedAccount[], change?: AppAccountChange) { held = next; if (change) for (const listener of listeners) listener(change); },
  };
}
