import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll } from "vite-plus/test";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../../../scripts/control-tako.ts";
import { request } from "../../../scripts/mcp-server.ts";
import { readHandoffs } from "./handoff-rows.ts";

export const told = (turn: any): string => {
  const content = turn.prompt?.message?.content;
  return `${turn.system}\n${typeof content === "string" ? content : JSON.stringify(content ?? "")}`;
};

export const seen = (turn: any): string => [turn.prompt.message.content, ...(turn.reads ?? [])].join("\n");

export async function fixture(test: (f: any) => Promise<void>, fakeEnv: NodeJS.ProcessEnv = {}) {
  const session = await launch(fakeEnv);
  try { await coordinate(session, test); } finally { await session.close(); }
}

const launch = (fakeEnv: NodeJS.ProcessEnv) => launchVerificationServer({ ...process.env, ...fakeEnv }, undefined, undefined, undefined, { scripted: true });

export function oneServerForTheFile() {
  const folder = mkdtempSync(join(tmpdir(), "tako-coordination-"));
  const textRoutes = join(folder, "routes.json");
  let session: VerificationServer;
  let threads: unknown;
  beforeAll(async () => {
    session = await launch({ FAKE_CLAUDE_TEXT_ROUTES: textRoutes });
    threads = { maxConcurrentPerBot: (await request("/api/config", {}, session.info.url) as any).threads.maxConcurrentPerBot };
  }, 90_000);
  afterAll(async () => {
    await session?.close();
    rmSync(folder, { recursive: true, force: true });
  }, 60_000);
  return async (test: (f: any) => Promise<void>, teammateReplyIs?: "ACK" | "NEEDS") => {
    rmSync(textRoutes, { force: true });
    if (teammateReplyIs) writeFileSync(textRoutes, JSON.stringify({ "<teammate_reply>": teammateReplyIs }));
    await request("/api/config", { method: "PUT", body: JSON.stringify({ threads }) }, session.info.url);
    const bots: string[] = [];
    try { await coordinate(session, test, bots); } finally {
      for (const id of bots) await request(`/api/bots/${id}`, { method: "DELETE" }, session.info.url);
    }
  };
}

async function coordinate(session: VerificationServer, test: (f: any) => Promise<void>, bots: string[] = []) {
  const cli = (...args: string[]) => runControlTako(args, { env: { TAKO_URL: session.info.url } }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") => request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.info.url) as Promise<any>;
  const newBot = async (name: string, section: string) => {
    const { bot } = await cli("new-bot", "--name", name, "--section", section);
    bots.push(bot.id);
    return bot;
  };
  const planPath = join(session.info.dataDir, "room-plan.json");
  const evidencePath = `${planPath}.evidence.jsonl`;
  rmSync(evidencePath, { force: true });
  const earlier = new Set(readHandoffs(session.info.dataDir).map(node => node.id));
  const folder = mkdtempSync(join(session.info.dataDir, "case-"));
  const chief = await newBot("Clive", "Leadership");
  const lead = await newBot("Engineering lead", "Engineering");
  const specialist = await newBot("Reviewer", "Engineering");
  await api(`/api/bots/${chief.id}`, { chiefOfStaff: true }, "PATCH");
  const plan: Record<string, any> = {
    [chief.id]: { steps: [{ arguments: { title: "Work", bot_ids: [lead.id], message: "Implement and independently verify the CSV export" } }], reply: "Assigned to Engineering", resumeReply: "The requested CSV export is implemented and verified" },
    [lead.id]: { steps: [{ arguments: { title: "Work", bot_ids: [specialist.id], message: "Independently verify the CSV export" } }], reply: "Sent for verification", resumeReply: "Implemented and reviewer confirmed checks" },
    [specialist.id]: { reply: "CSV boundary cases verified" },
  };
  const save = () => writeFileSync(planPath, JSON.stringify(plan));
  const nodes = () => readHandoffs(session.info.dataDir).filter(node => !earlier.has(node.id));
  const eventsOf = (id: string): string[] => {
    const db = new DatabaseSync(join(session.info.dataDir, "runtime.db"), { readOnly: true });
    try {
      return (db.prepare("SELECT kind FROM assignment_events WHERE assignment_id = ? ORDER BY id").all(id) as Array<{ kind: string }>).map(row => row.kind);
    } finally { db.close(); }
  };
  const evidence = () => existsSync(evidencePath) ? readFileSync(evidencePath, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  const messages = async (threadId: string) => (await api(`/api/threads/${threadId}/messages`)).messages;
  const jobState = async (threadId: string, botId: string) => (await messages(threadId)).findLast((message: any) => message.botJob?.side === "asked" && message.botJob.peer.botId === botId)?.botJob.state;
  const workOf = (botId: string) => nodes().find((node: any) => node.job && node.botId === botId)!.threadId;
  const start = async () => { save(); return cli("send", "--bot", chief.id, "--task", chief.activeTaskId, "--text", "Please have Engineering build and independently verify a CSV export. Own the result."); };
  const wait = () => cli("wait", "--bot", chief.id, "--task", chief.activeTaskId, "--timeout", "30");
  await test({ session, folder, cli, api, chief, lead, specialist, plan, save, start, wait, nodes, eventsOf, evidence, messages, jobState, workOf });
}
