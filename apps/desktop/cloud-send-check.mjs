// Security: credentials are compared by their fingerprints under one fresh nonce on both sides, so no secret travels.
import { randomBytes } from "node:crypto";
import { EMPTY } from "./cloud-send-parts.mjs";
import { fileArrived } from "./cloud-send-kinds.mjs";

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value : []);
const IDS = 5_000;
const ATTACHMENT_NAMES = 2_000;
const THREAD = /^[\w-]{1,200}$/u;

const JOURNAL_ROWS = 500;

export function roomsThatGo(here, bots) {
  return new Set(list(here?.rooms).filter((room) => record(room) && list(room.members).some((id) => bots.has(id))).map((room) => room.id));
}

export function roomsRemovedThere(here, there, chats) {
  const held = new Set(list(there?.rooms).map((room) => room.id));
  const went = (threadId) => record(chats) && chats[threadId] !== undefined;
  return list(here?.rooms).filter((room) => record(room) && !held.has(room.id) && list(room.threads).some(went)
    && list(here?.conversations).filter((head) => head.room === room.id).every((head) => went(head.threadId))).map((room) => `room:${room.id}`);
}

export function manifestGaps(here, there, { sent = {}, removed = new Set(), skip = new Set() } = {}) {
  const gaps = { items: [], parts: [], memory: [], rooms: [], connections: [], conversations: [], files: [], runs: [], journal: [], learned: [], teams: [], settings: [] };
  if (!record(here) || !record(there)) return null;
  const theirs = new Map(list(there.items).map((item) => [item.key, item]));
  const bots = new Set();
  const carried = new Set();
  for (const item of list(here.items)) {
    if (removed.has(item.key) || skip.has(item.key) || (item.bot && (removed.has(`bot:${item.bot}`) || skip.has(`bot:${item.bot}`)))) continue;
    carried.add(item.key);
    if (item.kind === "bot") bots.add(item.id);
    const on = theirs.get(item.key);
    if (!on) { gaps.items.push({ key: item.key, kind: item.kind, label: item.label }); continue; }
    // Logins and 1Password are compared by their secrets' fingerprints, never by when they changed.
    if (item.kind === "login" || item.kind === "1password") continue;
    const differs = Object.entries(item.parts ?? {}).filter(([part, hash]) => {
      const cloud = on.parts?.[part] ?? EMPTY;
      const pair = sent[item.key]?.[part];
      return hash !== cloud && !(Array.isArray(pair) && (pair[0] === hash || pair[1] !== cloud));
    }).map(([part]) => part);
    if (differs.length) gaps.parts.push({ key: item.key, label: item.label, parts: differs });
  }
  const notes = new Map(list(there.memory).map((note) => [`${note.bot}/${note.path}`, note]));
  for (const note of list(here.memory)) {
    if (!bots.has(note.bot)) continue;
    const held = notes.get(`${note.bot}/${note.path}`);
    const lines = new Set(list(held?.lines));
    if (!held || (Array.isArray(note.lines) ? note.lines.some((line) => !lines.has(line)) : held.hash !== note.hash)) gaps.memory.push({ bot: note.bot, path: note.path });
  }
  const journals = new Map(list(there.journal).map((entry) => [entry.bot, list(entry.ids)]));
  for (const entry of list(here.journal)) {
    const held = journals.get(entry.bot) ?? [];
    const ids = new Set(held);
    if (bots.has(entry.bot) && held.length < JOURNAL_ROWS && list(entry.ids).some((id) => !ids.has(id))) gaps.journal.push(entry.bot);
  }
  const known = new Set([...list(there.learned), ...list(there.forgotten)]);
  for (const fact of list(here.learned)) if (!known.has(fact)) gaps.learned.push(fact);
  const teams = new Map(list(there.teams).map((team) => [team.section, team]));
  for (const team of list(here.teams)) {
    const held = teams.get(team.section);
    const context = new Set(list(held?.context)), memory = new Set(list(held?.memory));
    if (list(team.context).some((line) => !context.has(line)) || list(team.memory).some((key) => !memory.has(key))) gaps.teams.push(team.section);
  }
  const going = roomsThatGo(here, bots);
  const rooms = new Set(list(there.rooms).map((room) => room.id));
  for (const room of list(here.rooms)) if (going.has(room.id) && !removed.has(`room:${room.id}`) && !rooms.has(room.id)) gaps.rooms.push({ id: room.id, name: room.name });
  const connections = new Set(list(there.connections));
  for (const id of list(here.connections)) if (!skip.has(id) && !connections.has(id)) gaps.connections.push(id);
  const conversations = new Map(list(there.conversations).map((head) => [head.threadId, head]));
  for (const head of list(here.conversations)) {
    if (removed.has(head.threadId) || (head.bot && !bots.has(head.bot)) || (head.room && (!going.has(head.room) || removed.has(`room:${head.room}`)))) continue;
    const held = conversations.get(head.threadId);
    if (!held) { gaps.conversations.push(head.threadId); continue; }
    if (Object.keys(record(head.settings) ? head.settings : {}).some((key) => !record(held.settings) || held.settings[key] === undefined)) gaps.settings.push(head.threadId);
  }
  const files = new Map(list(there.files).map((file) => [file.path, file]));
  for (const file of list(here.files)) {
    const bot = /^(?:workspaces|task-workspaces)\/([\w-]{1,128})\//u.exec(file.path)?.[1];
    if (bots.has(bot) && !fileArrived(file, files)) gaps.files.push(file.path);
  }
  const runs = new Set(list(there.runs).map((run) => run.id));
  for (const run of list(here.runs)) if (carried.has(`routine:${run.routine}`) && !runs.has(run.id)) gaps.runs.push(run.id);
  return gaps;
}

export const noGaps = (gaps) => Boolean(gaps) && Object.values(gaps).every((entries) => entries.length === 0);

/** A conversation's row ids on this computer, and its visible path's, a chunk at a time. */
export async function* rowIdChunks(localJson, threadId) {
  for (let from = 0, more = true; more; from += IDS) {
    const page = await localJson(`/api/cloud-send/chats/ids?thread=${threadId}&from=${from}`);
    if (!record(page)) throw new Error("Takodachi on this computer did not list a conversation's rows.");
    more = page.more === true;
    yield { ids: list(page.ids), path: list(page.path), leaf: page.leaf ?? null, more };
  }
}

export async function checkChats({ localJson, session, threads }) {
  const out = [];
  for (const threadId of threads.filter((id) => THREAD.test(id))) {
    let missing = 0, unstamped = 0, after = null, holds = true, cloud = null, localLeaf = null, length = 0;
    for await (const chunk of rowIdChunks(localJson, threadId)) {
      localLeaf = chunk.leaf ?? localLeaf;
      length += chunk.path.length;
      const asked = { threadId, ids: chunk.ids, ...(holds ? { path: { after, ids: chunk.path, last: !chunk.more } } : {}) };
      const answer = await session.call("POST", "/api/cloud-send/chats/verify", { v: 1, conversations: [asked] });
      const checked = answer.ok ? list(answer.body?.conversations).find((entry) => entry?.threadId === threadId) : null;
      if (!checked) throw Object.assign(new Error("The other computer did not check the chats."), { status: answer.status });
      missing += list(checked.missing).length;
      unstamped += Number.isSafeInteger(checked.unstamped) ? checked.unstamped : 0;
      if (asked.path) {
        holds = checked.path?.holds === true;
        after = checked.path?.at ?? null;
        if (!chunk.more) cloud = checked.path;
      }
    }
    const path = !holds ? "broken" : cloud && cloud.leaf === localLeaf && cloud.length === length ? "equal" : "inside";
    out.push({ threadId, missing, unstamped, path });
  }
  return out;
}

/** A move's check passes when nothing is missing: no gap, every conversation's rows there on a path that holds with
 * each line of the owner's carrying them, and every attachment and credential there as it is here. */
export const checkPassed = ({ gaps, chats, attachments, secrets }) => noGaps(gaps)
  && chats.every((thread) => !thread.missing && !thread.unstamped && thread.path !== "broken")
  && !attachments.length && !secrets.differs.length && !secrets.missing.length;

export async function missingAttachments(session, names) {
  const missing = [];
  for (let i = 0; i < names.length; i += ATTACHMENT_NAMES) {
    const asked = names.slice(i, i + ATTACHMENT_NAMES);
    const answer = await session.call("POST", "/api/cloud-send/chats/attachments", { names: asked });
    if (!answer.ok) throw Object.assign(new Error("The other computer did not check the attachments."), { status: answer.status });
    missing.push(...list(answer.body?.missing).filter((name) => asked.includes(name)));
  }
  return missing;
}

export async function checkSecrets({ handoff, session, skip = new Set(), nonce = randomBytes(32).toString("base64url") }) {
  const here = (await handoff({ kind: "verify-secrets", nonce }))?.secrets;
  const answer = await session.call("POST", "/api/cloud-send/verify-secrets", { nonce });
  const there = answer.ok ? answer.body?.secrets : null;
  if (!record(here) || !record(there)) throw Object.assign(new Error("The credentials could not be checked."), { status: answer.status });
  const out = { equal: [], differs: [], missing: [] };
  for (const [id, value] of Object.entries(here)) {
    if (skip.has(id)) continue;
    out[typeof there[id] !== "string" ? "missing" : there[id] === value ? "equal" : "differs"].push(id);
  }
  return out;
}
