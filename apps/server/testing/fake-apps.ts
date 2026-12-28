import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { create } from "tar";

import type { AppEffect } from "../../../packages/shared/connected-apps.ts";
import type { Catalog, CatalogApp } from "../app-actions/catalog.ts";

const VERSION = "1.0.0";
const LETTER = ["receiver[]", "cc[]", "bcc[]", "subject", "body", "body_type"];
const RAW = "custom_api_call";

const APPS: Record<string, { label: string; account?: string | null; actions: Record<string, [label: string, effect: AppEffect, ...fields: string[]]> }> = {
  gmail: { label: "Gmail", actions: {
    gmail_search_email: ["Search Email", "read", "from", "to", "subject", "content", "after_date", "before_date", "has_attachment?", "max_results#"],
    gmail_list_threads: ["List Threads", "read", "query", "max_results#"],
    gmail_get_message: ["Get Message", "read", "message_id"],
    gmail_get_thread: ["Get Thread", "read", "thread_id", "format"],
    gmail_list_drafts: ["List Drafts", "read", "query", "max_results#"],
    gmail_get_draft: ["Get Draft", "read", "draft_id"],
    gmail_create_draft: ["Create Draft", "write", ...LETTER, "thread_id"],
    gmail_update_draft: ["Update Draft", "write", "draft_id", ...LETTER, "thread_id"],
    gmail_send_draft: ["Send Draft", "write", "draft_id"],
    gmail_send_email: ["Send Email", "write", ...LETTER],
    [RAW]: ["Custom API Call", "write"],
  } },
  googlecalendar: { label: "Google Calendar", actions: {
    google_calendar_list_events: ["List Events", "read", "calendar_id", "start_date", "end_date", "search", "singleEvents?"],
    google_calendar_list_calendars: ["List Calendars", "read"],
    google_calendar_create_event: ["Create Event", "write", "title", "attendees[]"],
    [RAW]: ["Custom API Call", "write"],
  } },
  googledrive: { label: "Google Drive", actions: {
    drive_search_files: ["Search Files and Folders", "read", "query"],
    drive_get_file: ["Get File or Folder", "read", "file_id"],
    drive_set_public_access: ["Set Public Access", "write", "file_id", "role"],
    drive_share_file: ["Share File with User", "write", "file_id", "user_email", "role"],
    drive_trash_file: ["Trash File", "delete", "file_id"],
    [RAW]: ["Custom API Call", "write"],
  } },
  shop: { label: "Corner Shop", actions: {
    create_order: ["Create Order", "write", "item"],
  } },
  slack: { label: "Slack", account: "Harrow Studio", actions: {
    slack_list_channels: ["List Channels", "read"],
    slack_post_message: ["Post Message", "write", "channel", "text", "threadTs"],
    slack_delete_message: ["Delete Message", "delete", "ts"],
    [RAW]: ["Custom API Call", "write"],
  } },
  twitter: { label: "X", account: "@harrowstudio", actions: {
    "create-tweet": ["Create Tweet", "write", "text"],
    [RAW]: ["Custom API Call", "write"],
  } },
  discord: { label: "Discord", account: null, actions: {
    discord_send_message: ["Send Message", "write", "channel_id", "content"],
    [RAW]: ["Custom API Call", "write"],
  } },
  bluesky: { label: "Bluesky", account: null, actions: {
    bluesky_create_post: ["Create Post", "write", "text"],
    [RAW]: ["Custom API Call", "write"],
  } },
};

export interface FakeAppCall { app: string; action: string; input: Record<string, unknown> }

export interface FakeApps {
  catalogDir: string;
  key: { address: string };
  calls: FakeAppCall[];
  answer: (call: FakeAppCall) => unknown;
  holdDownload(): { asked: Promise<void>; release(): void };
  close(): Promise<void>;
}

export async function startFakeApps(): Promise<FakeApps> {
  const folder = mkdtempSync(join(tmpdir(), "fake-apps-"));
  const archives = new Map<string, Buffer>();
  for (const [id, { label, account = "me@example.test", actions }] of Object.entries(APPS)) {
    const cwd = join(folder, id);
    mkdirSync(join(cwd, "package"), { recursive: true });
    copyFileSync(new URL("./fake-apps/index.cjs", import.meta.url), join(cwd, "package", "index.cjs"));
    writeFileSync(join(cwd, "package", "package.json"), JSON.stringify({ name: `fake-${id}`, version: VERSION, main: "index.cjs" }));
    writeFileSync(join(cwd, "package", "actions.json"), JSON.stringify({ id, label, account, actions: Object.entries(actions).map(([name, [title, , ...fields]]) => ({ name, label: title, fields, raw: name === RAW })) }));
    await create({ cwd, file: join(cwd, "package.tgz"), gzip: true }, ["package"]);
    archives.set(`/${id}.tgz`, readFileSync(join(cwd, "package.tgz")));
  }

  let held: { asked: () => void; released: Promise<void> } | undefined;
  const fake = { calls: [] as FakeAppCall[], answer: ((call) => call.action === "drive_get_file" ? { id: call.input.file_id, name: "Supplier prices 2027" } : { ok: true }) as FakeApps["answer"] };
  const server = createServer(async (request, response) => {
    const path = request.url ?? "/", archive = archives.get(path);
    if (archive) {
      held?.asked();
      await held?.released;
      return void response.end(archive);
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const [, , app, action] = path.split("/") as [string, string, string, string];
    const call = { app, action, input: JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown> };
    fake.calls.push(call);
    const answered = await fake.answer(call);
    response.writeHead((answered as { status?: number }).status ?? 200, { "content-type": "application/json" });
    response.end(JSON.stringify(answered));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const apps = Object.entries(APPS).map(([id, { label, actions }]): CatalogApp => ({
    id, label, about: label, categories: ["communication"], actions: Object.keys(actions).length, package: `fake-${id}`, version: VERSION, main: "index.cjs", logo: "", keyAuthType: "CUSTOM_AUTH",
    ways: [{ kind: "key", fields: [{ name: "address", label: "Address", kind: "text", required: true }] }],
    files: [{ unpackInto: "", url: `${address}/${id}.tgz`, integrity: `sha512-${createHash("sha512").update(archives.get(`/${id}.tgz`)!).digest("base64")}` }],
  }));
  const actions: Catalog["actions"] = Object.fromEntries(Object.entries(APPS).map(([id, app]) => [id, Object.entries(app.actions)
    .map(([name, [label, effect]]) => ({ name, label, about: label, effect, ...(name === RAW ? { raw: true as const } : {}) }))]));
  writeFileSync(join(folder, "apps.json"), JSON.stringify(apps));
  writeFileSync(join(folder, "actions.json"), JSON.stringify(actions));
  writeFileSync(join(folder, "events.json"), "{}");

  return Object.assign(fake, {
    catalogDir: folder, key: { address },
    holdDownload() {
      let asked = () => {}, release = () => {};
      const reached = new Promise<void>((resolve) => { asked = resolve; }), released = new Promise<void>((resolve) => { release = resolve; });
      held = { asked, released };
      return { asked: reached, release: () => { held = undefined; release(); } };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      rmSync(folder, { recursive: true, force: true });
    },
  });
}
