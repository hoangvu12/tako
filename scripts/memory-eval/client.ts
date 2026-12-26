// The few HTTP calls the eval makes against a sandbox server: the same routes the app uses.
import { setTimeout as sleep } from "node:timers/promises";
import type { LibraryFactView, LibraryView } from "../../packages/shared/memory-library.ts";
import type { VaultContact } from "../../packages/shared/vault-contacts.ts";

export const log = (...parts: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...parts);

export const EVERY_DAY = { type: "daily", time: "08:00", weekdays: [0, 1, 2, 3, 4, 5, 6] };

export const TURN_ENDED = ["needs-input", "completed", "failed", "stalled", "idle"];

export async function waitFor(check: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await sleep(500);
  }
  return check();
}

export type Api = ReturnType<typeof client>;

export function client(base: string) {
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: base },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const parsed = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${parsed.error ?? "?"}`);
    return parsed;
  };
  const library = (botId: string): Promise<LibraryView> => call("GET", `/api/bots/${botId}/library`);

  async function waitTurn(threadId: string, timeoutMs: number): Promise<string> {
    let version: string | undefined;
    let state = "";
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const q = new URLSearchParams({ scope: "turn", ...(version ? { version, wait: "5000" } : {}) });
      const job = await call("GET", `/api/threads/${threadId}/job?${q}`);
      state = job.state;
      if (version !== undefined && TURN_ENDED.includes(state)) return state;
      if (Date.now() > deadline) return `timeout(${state})`;
      version = String(job.version);
    }
  }

  async function post(path: string, query: Record<string, string>, name: string, mime: string, bytes: Uint8Array): Promise<{ path: string; name: string }> {
    const q = new URLSearchParams({ ...query, uploadId: crypto.randomUUID() });
    const res = await fetch(`${base}${path}?${q}`, { method: "POST", headers: { "content-type": mime, origin: base }, body: bytes });
    const parsed = await res.json().catch(() => ({}));
    if (!res.ok || !parsed.path) throw new Error(`POST ${path} (${name}) -> ${res.status}: ${parsed.error ?? "?"}`);
    return { path: parsed.path, name: parsed.name ?? name };
  }

  return {
    call,
    async createBot(name: string, model: string): Promise<{ id: string; threadId: string }> {
      const { bot } = await call("POST", "/api/bots", { name });
      await call("PATCH", `/api/bots/${bot.id}`, { name, modelSelection: { instanceId: "gw", model }, computer: "off", browser: false });
      return { id: bot.id, threadId: bot.threadId };
    },
    upload: (name: string, mime: string, bytes: Uint8Array) => post("/api/files", { name }, name, mime, bytes),
    uploadImage: (name: string, mime: string, bytes: Uint8Array) => post("/api/attachments", {}, name, mime, bytes),
    async waitIdle(threadId: string, timeoutMs: number, { quietPolls = 2, startMs = 800, pollMs = 700 } = {}): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      await sleep(startMs);
      let quiet = 0;
      for (;;) {
        const job = await call("GET", `/api/threads/${threadId}/job?scope=turn`).catch(() => ({ state: "unreachable" }));
        quiet = TURN_ENDED.includes(job.state) ? quiet + 1 : 0;
        if (quiet >= quietPolls) return job.state;
        if (Date.now() > deadline) return `timeout(${job.state})`;
        await sleep(pollMs);
      }
    },
    async runRoutine(routineId: string, timeoutMs = 240_000): Promise<{ status: string; output: string }> {
      const { run } = await call("POST", `/api/routines/${routineId}/run`, {});
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        await sleep(2_000);
        const { runs } = await call("GET", "/api/routines");
        const now = (runs as Array<{ id: string; status: string; output?: string; report?: { state: string } }>).find((one) => one.id === run.id);
        const output = now?.output ?? "";
        if (now && ["completed", "failed", "cancelled", "missed"].includes(now.status) && now.report?.state !== "pending") return { status: now.status, output };
        if (Date.now() > deadline) return { status: `timeout(${now?.status})`, output };
      }
    },
    async bots(): Promise<Array<{ id: string; name: string }>> {
      return (await call("GET", "/api/bots?messages=0")).bots;
    },
    async newThread(botId: string): Promise<string> {
      const created = await call("POST", `/api/bots/${botId}/tasks`, { select: false });
      return created.task.threadId ?? created.task.id;
    },
    async say(botId: string, threadId: string, text: string): Promise<{ reply: string; state: string }> {
      const before = (await call("GET", `/api/threads/${threadId}/messages?limit=200`)).messages.length;
      await call("POST", `/api/bots/${botId}/messages`, { text, threadId });
      const state = await waitTurn(threadId, 240_000);
      const after = (await call("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as Array<{ role: string; kind?: string; text?: string }>;
      const reply = after.slice(before).filter((m) => m.role !== "user" && m.kind === "text" && m.text).map((m) => m.text).join("\n");
      return { reply, state };
    },
    async aboutMe(): Promise<string> {
      return (await call("GET", "/api/config")).profile?.aboutMe ?? "";
    },
    library,
    async searchMemory(botId: string, query: string): Promise<LibraryFactView[]> {
      return (await call("GET", `/api/bots/${botId}/library/search?${new URLSearchParams({ query })}`)).facts;
    },
    async contacts(): Promise<VaultContact[]> {
      return (await call("GET", "/api/vault/contacts")).contacts;
    },
    async botMemory(botId: string): Promise<Record<string, string>> {
      const view = await library(botId);
      const byPath: Record<string, LibraryFactView[]> = {};
      for (const fact of [...view.facts, ...view.shared]) (byPath[fact.path] ??= []).push(fact);
      return {
        ...Object.fromEntries(Object.entries(byPath).map(([path, facts]) => [path, factLines(facts)])),
        ...(view.review.length ? { review: factLines(view.review) } : {}),
      };
    },
  };
}

export const factLines = (facts: readonly LibraryFactView[]) => facts.map((fact) => `- ${fact.text}`).join("\n");

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const attached = (kind: "file" | "image") => (file: { path: string; name: string }) => `<attached-${kind} path="${attribute(file.path)}" name="${attribute(file.name)}" />`;

export const attachedFileTag = attached("file");
export const attachedImageTag = attached("image");
