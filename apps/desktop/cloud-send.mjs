import { AUTOMATION_KINDS, BOT_PARTS, EMPTY, MOVE_BOT_PARTS, MOVE_KINDS, PICTURE_PART, itemKey, parseSendSummary, pendingRows, planSend } from "./cloud-send-parts.mjs";
import { createMoveKinds, mergeRoutines } from "./cloud-send-kinds.mjs";
import { checkChats, checkPassed, manifestGaps, missingAttachments, rowIdChunks } from "./cloud-send-check.mjs";

const LOCAL_ROUTE = /^\/api\/(?:cloud-send|cloud-send\?move=1|cloud-send\/manifest|cloud-send\/chats|cloud-send\/chats\?attachments=1|cloud-send\/kind\?key=[\w%.-]{1,300}|cloud-send\/memory|cloud-send\/memory\?bot=[\w-]{1,128}|cloud-send\/files|cloud-send\/files\?path=[\w%.()~!*'-]{1,12000}&offset=\d{1,16}&length=\d{1,9}|cloud-send\/chats\/rows\?thread=[\w-]{1,200}&after=\d{1,16}&id=[\w%.-]{0,600}|cloud-send\/chats\/ids\?thread=[\w-]{1,200}&from=\d{1,9}|cloud-send\/chats\/attachment\/[A-Za-z0-9-]{1,80}\.[A-Za-z0-9]{1,10}|bots\?messages=0|bots\/[\w-]{1,128}\/(?:skills|skills\/[a-z0-9-]{1,64}|memory|memory\/file\?path=[\w%.-]{1,200})|attachments\/[A-Za-z0-9-]{1,80}\.(?:png|jpg|gif|webp))$/u;
const CHATS_BATCH_BYTES = 4 * 1024 * 1024;
const CHATS_BATCH_PAGES = 40;
const ATTACHMENT_NAMES = 2000;
const ROW_IDS = 10_000;
const ROW_ID_CONVERSATIONS = 200;
const PICTURE_TYPES = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const OUTDATED_FOR_MOVE = "The other computer runs an older version of Takodachi. Update it there; your bots then move by themselves.";

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const sentence = (value) => (typeof value === "string" && value.trim() ? value.trim().replace(/\s+/g, " ").slice(0, 300) : null);


export class CloudSendError extends Error {
  constructor(code, message, options) { super(message, options); this.name = "CloudSendError"; this.code = code; }
}

export function unanswered(error, depth = 0) {
  if (!error || depth > 4) return false;
  if ((error.name === "TypeError" && /fetch/iu.test(error.message ?? "")) || error.name === "TimeoutError" || error.name === "AbortError") return true;
  if (Number.isInteger(error.status) && error.status >= 500) return true;
  return unanswered(error.cause, depth + 1);
}

function refusal(answer, fallback) {
  if (answer.status === 401 || answer.status === 403) return "The other computer did not let this app make the change. Connect to it again in this app, then try again.";
  if (answer.status === 409 && /limited to \d+ bots/u.test(answer.body?.error ?? "")) return sentence(answer.body.error);
  return sentence(answer.body?.error) ? `The other computer said: ${sentence(answer.body.error)}` : fallback;
}

const pick = (source, names) => Object.fromEntries(names.filter((name) => source[name] !== undefined && source[name] !== null).map((name) => [name, source[name]]));

export function botPatch(bot, parts, cloudBots) {
  const body = {};
  for (const part of parts) {
    const names = BOT_PARTS[part];
    if (names) Object.assign(body, pick(bot, names));
  }
  if (body.approvalMode === "custom") delete body.approvalMode;
  if (Array.isArray(body.peers)) body.peers = body.peers.filter((id) => cloudBots.has(id));
  if (record(body.modelSelection)) body.modelSelection = pick(body.modelSelection, ["instanceId", "model", "effort", "variant"]);
  if (parts.includes("model") && record(body.modelSelection)) body.requireAvailableModel = true;
  return body;
}

const outcomeOf = (value) => record(value) && Number.isSafeInteger(value.at) && record(value.result) ? value : null;
export function parseSendState(value) {
  const clouds = {};
  if (record(value?.clouds)) {
    for (const [origin, entry] of Object.entries(value.clouds)) {
      if (!/^https?:\/\/[^/\s]+$/u.test(origin) || !record(entry)) continue;
      clouds[origin] = {
        sent: record(entry.sent) ? entry.sent : {},
        off: record(entry.off) ? Object.fromEntries(Object.entries(entry.off).filter(([, why]) => why === "you" || why === "removed")) : {},
        last: outcomeOf(entry.last),
        chats: record(entry.chats) ? Object.fromEntries(Object.entries(entry.chats).filter(([threadId, cursor]) => /^[\w-]{1,200}$/u.test(threadId)
          && (cursor === "removed" || (record(cursor) && Number.isSafeInteger(cursor.after) && typeof cursor.id === "string")))) : {},
        created: record(entry.created) ? Object.fromEntries(Object.entries(entry.created).filter(([key, on]) => key.startsWith("bot:") && on === true)) : {},
        creating: record(entry.creating) ? Object.fromEntries(Object.entries(entry.creating).filter(([key, on]) => key.startsWith("bot:") && on === true)) : {},
        files: record(entry.files) ? Object.fromEntries(Object.entries(entry.files).filter(([path, sha]) => typeof sha === "string" && /^[a-f0-9]{64}$/u.test(sha) && path.length <= 4096)) : {},
        on: record(entry.on) ? Object.fromEntries(Object.entries(entry.on).filter(([key, on]) => /^(?:routine|call|webhook|app-event):[\w-]{1,128}$/u.test(key) && typeof on === "boolean")) : {},
      };
    }
  }
  return { v: 1, clouds };
}

function emptyResult() {
  return { bots: [], updatedBots: [], skills: 0, chats: null, failed: [], notes: [], moved: 0, memory: 0, files: { sent: 0, kept: 0 }, conversationSettings: 0 };
}

export function createCloudSend({ local, cloud, store, bot, now = Date.now }) {
  let saved = parseSendState(safeRead(store));
  const scoped = (route) => `${route}${route.includes("?") ? "&" : "?"}bot=${bot}`;
  const SUMMARY = scoped("/api/cloud-send?move=1");

  function safeRead(source) { try { return source.read(); } catch { return null; } }
  function persist() { try { store.write(saved); } catch {} }
  const entry = (origin) => (saved.clouds[origin] ??= { sent: {}, off: {}, last: null, chats: {}, created: {}, creating: {}, files: {}, on: {} });
  const removedOnly = (off) => Object.fromEntries(Object.entries(off).filter(([, why]) => why === "removed"));
  const allowed = (route) => LOCAL_ROUTE.test(route.replace(/[?&]bot=[\w-]{1,128}$/u, ""));
  async function localJson(route) {
    if (!allowed(route)) throw new CloudSendError("invalid", "Unsupported local request.");
    const response = await local(route);
    if (!response.ok) throw new CloudSendError("local", "Takodachi on this computer did not answer. Try again in a moment.");
    return response.json();
  }
  async function localBytes(route) {
    if (!allowed(route)) throw new CloudSendError("invalid", "Unsupported local request.");
    const response = await local(route);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  }
  const kinds = createMoveKinds({ localJson, localBytes, entry, persist, refusal, scoped });

  function plan(origin, mine, theirs) {
    const kept = entry(origin);
    const planned = planSend({ local: mine, cloud: theirs, sent: kept.sent, off: removedOnly(kept.off), force: Object.keys(kept.created) });
    let changed = false;
    for (const [key, parts] of Object.entries(planned.baseline)) { kept.sent[key] = { ...kept.sent[key], ...parts }; changed = true; }
    for (const key of planned.removed) { kept.off[key] = "removed"; delete kept.sent[key]; delete kept.created[key]; changed = true; }
    if (changed) persist();
    return planned;
  }

  function planPass(origin, mine, theirs) {
    const planned = plan(origin, mine, theirs);
    mergeRoutines(planned.rows);
    const { sent } = entry(origin);
    const here = new Map(mine.items.map((item) => [item.key, item])), there = new Map(theirs.items.map((item) => [item.key, item]));
    for (const row of planned.rows) {
      for (const part of row.differs ?? []) sent[row.key] = { ...sent[row.key], [part]: [here.get(row.key).parts[part], there.get(row.key)?.parts[part] ?? EMPTY] };
    }
    persist();
    return planned;
  }

  async function send() {
    const origin = cloud.origin();
    if (!origin) throw new CloudSendError("no_cloud", "This computer has no other computer to move to yet.");
    const kept = entry(origin);
    try {
      const mine = parseSendSummary(await localJson(SUMMARY));
      if (!mine) throw new CloudSendError("local", "Takodachi on this computer did not answer. Try again in a moment.");
      const result = emptyResult();
      const latest = await sendItems(origin, mine, result);
      kept.last = { at: now(), result };
      persist();
      plan(origin, mine, latest);
      return kept.last;
    } catch (error) {
      kept.last = { at: now(), result: emptyResult(), error: sentence(error?.message) ?? "Nothing could be sent to the other computer. Try again." };
      persist();
      throw error;
    }
  }

  async function assertTakesMove(session) {
    const described = await session.call("GET", "/.well-known/duskbot/environment");
    if (!(Number(described.body?.capabilities?.move) >= 1)) throw new CloudSendError("outdated", OUTDATED_FOR_MOVE);
  }

  async function sendItems(origin, mine, result) {
    const session = await cloud.open().catch((error) => { throw new CloudSendError("session", sentence(error?.message) ?? "This app could not sign in to the other computer. Try again.", { cause: error }); });
    try {
      const before = await session.call("GET", SUMMARY);
      if (before.status === 404) throw new CloudSendError("outdated", OUTDATED_FOR_MOVE);
      const theirs = before.ok ? parseSendSummary(before.body) : null;
      if (!theirs) throw new CloudSendError("unreachable", refusal(before, "The other computer did not answer. Try again."));
      await assertTakesMove(session);
      settleCreating(origin, theirs);
      const planned = planPass(origin, mine, theirs);
      const rows = pendingRows(planned);
      const cloudBots = new Set(theirs.items.filter((item) => item.kind === "bot" && item.id).map((item) => item.id));
      const localItems = new Map(mine.items.map((item) => [item.key, item]));
      const cloudItems = new Map(theirs.items.map((item) => [item.key, item]));
      const ctx = { origin, session, result, cloudBots, localItems, cloudItems, planned: new Map(planned.rows.map((row) => [row.key, row])), bots: null, skillLists: new Map(),
        sentKeys: new Set(), sentParts: {}, recorded: new Set() };
      const order = { "library-skill": 0, "imported-skill": 0, bot: 1, skill: 2, "tracked-tasks": 2 };
      const automations = new Set(AUTOMATION_KINDS);
      const goRow = async (row) => {
        try { await sendRow(ctx, row); }
        catch (error) { result.failed.push({ key: row.key, kind: row.kind, label: row.label, error: sentence(error?.message) ?? "It could not be sent.", ...(error?.final === true ? { final: true } : {}) }); }
        await recordItem(ctx, row.key).catch(() => {});
      };
      for (const row of rows.filter((entry) => !automations.has(entry.kind)).sort((a, b) => order[a.kind] - order[b.kind])) await goRow(row);
      const moved = await movedBots(ctx);
      await kinds.moveMemory(ctx, moved);
      try { await kinds.moveFiles(ctx, moved); }
      catch (error) { result.failed.push({ key: "files", kind: "files", label: "Files", error: sentence(error?.message) ?? "The files could not be sent." }); }
      const after = parseSendSummary((await session.call("GET", SUMMARY)).body);
      if (after) remember(origin, ctx, after);
      const latest = after ?? theirs;
      if (latest.chats) {
        try {
          await sendChatRows(origin, session, latest, result);
          await stampHeld(origin, session, latest);
        } catch (error) { result.failed.push({ key: "chats", kind: "chats", label: "Chats", error: sentence(error?.message) ?? "The chats could not be added." }); }
      }
      try { result.conversationSettings = await kinds.moveSettings(ctx); }
      catch (error) { result.failed.push({ key: "conversation-settings", kind: "chats", label: "Chats", error: sentence(error?.message) ?? "The chats' settings could not be added." }); }
      const last = rows.filter((entry) => automations.has(entry.kind));
      for (const row of last) await goRow(row);
      return last.length ? parseSendSummary((await session.call("GET", SUMMARY)).body) ?? latest : latest;
    } finally {
      try { await session.close(); } catch {}
    }
  }

  async function movedBots(ctx) {
    const bots = await localBots(ctx);
    return [...ctx.cloudBots].filter((id) => bots.has(id) && ctx.localItems.has(itemKey.bot(id))).map((id) => ({ id, name: bots.get(id).name }));
  }

  async function chatsWaiting(origin, theirs) {
    const listed = await localJson(scoped("/api/cloud-send/chats"));
    const kept = entry(origin);
    const cloudBots = new Set(theirs.items.filter((item) => item.kind === "bot" && item.id).map((item) => item.id));
    const id = (value) => typeof value === "string" && /^[\w-]{1,128}$/u.test(value);
    const thread = (value) => typeof value === "string" && /^[\w-]{1,200}$/u.test(value);
    const keptHere = (botId) => kept.off[itemKey.bot(botId)] === "removed";
    const conversations = (Array.isArray(listed?.conversations) ? listed.conversations : []).filter((head) => record(head)
      && id(head.bot) && thread(head.threadId) && Number.isSafeInteger(head.last) && typeof head.lastId === "string");
    const waiting = conversations.filter((head) => {
      const cursor = kept.chats[head.threadId];
      if (cursor === "removed" || !cloudBots.has(head.bot) || keptHere(head.bot)) return false;
      return !cursor || cursor.after !== head.last || cursor.id !== head.lastId;
    });
    return { dataDir: typeof listed?.dataDir === "string" ? listed.dataDir : "", ready: waiting.filter((head) => !head.busy), busy: waiting.filter((head) => head.busy).length };
  }

  async function sendChatRows(origin, session, theirs, result) {
    const { dataDir, ready, busy } = await chatsWaiting(origin, theirs);
    const kept = entry(origin);
    const held = new Set();
    let batch = [], bytes = 0;
    result.chats = { conversations: 0, messages: 0, left: busy };
    const flush = async () => {
      if (!batch.length) return;
      const names = [...new Set(batch.flatMap((page) => page.attachments))];
      for (let i = 0; i < names.length; i += ATTACHMENT_NAMES) {
        const asked = names.slice(i, i + ATTACHMENT_NAMES);
        const checked = await session.call("POST", "/api/cloud-send/chats/attachments", { names: asked });
        if (!checked.ok) throw new CloudSendError("refused", refusal(checked, "The other computer could not take the chats' attachments."));
        for (const name of Array.isArray(checked.body?.missing) ? checked.body.missing.filter((name) => asked.includes(name)) : []) {
          const file = await localBytes(`/api/cloud-send/chats/attachment/${name}`);
          if (!file) continue;
          const stored = await session.upload(`/api/cloud-send/chats/attachment/${name}`, file, "application/octet-stream");
          if (stored.status === 413 || stored.status === 507) {
            result.failed.push({ key: `attachment:${name}`, kind: "chats", label: "Attachment", error: stored.status === 507
              ? "The other computer's room for attachments is full, so an attachment did not go. Its chat went without it."
              : "An attachment is bigger than the other computer takes, so it did not go. Its chat went without it.", ...(stored.status === 413 ? { final: true } : {}) });
            continue;
          }
          if (!stored.ok) throw new CloudSendError("refused", refusal(stored, "The other computer could not take an attachment of the chats."));
        }
      }
      const answer = await session.call("POST", "/api/cloud-send/chats", { v: 1, dataDir, 
        conversations: batch.map(({ bot, threadId, task, rows, leaf, sent }) => ({ bot, threadId, task, rows, leaf, sent })) });
      if (!answer.ok) throw new CloudSendError("refused", refusal(answer, "The other computer could not add the chats."));
      const accepted = new Set(Array.isArray(answer.body?.accepted) ? answer.body.accepted : []);
      const removed = new Set(Array.isArray(answer.body?.removed) ? answer.body.removed : []);
      for (const page of batch) {
        if (accepted.has(page.threadId) && typeof page.lastId === "string") kept.chats[page.threadId] = { after: page.last, id: page.lastId };
        else {
          if (!held.has(page.threadId) && !(removed.has(page.threadId) && page.sent)) result.chats.left++;
          held.add(page.threadId);
          if (removed.has(page.threadId) && page.sent) kept.chats[page.threadId] = "removed";
        }
      }
      result.chats.conversations += Number.isSafeInteger(answer.body?.conversations) ? answer.body.conversations : 0;
      result.chats.messages += Number.isSafeInteger(answer.body?.messages) ? answer.body.messages : 0;
      persist();
      batch = []; bytes = 0;
    };
    for (const head of ready) {
      let cursor = record(kept.chats[head.threadId]) ? kept.chats[head.threadId] : null;
      for (let pages = 0; pages < 10_000 && !held.has(head.threadId); pages++) {
        const page = await localJson(`/api/cloud-send/chats/rows?thread=${head.threadId}&after=${cursor?.after ?? 0}&id=${encodeURIComponent(cursor?.id ?? "")}`);
        if (!record(page) || !Array.isArray(page.rows)) break;
        if (page.restarted) delete kept.chats[head.threadId];
        if (page.rows.length) {
          const size = Buffer.byteLength(JSON.stringify(page.rows), "utf8");
          if (bytes + size > CHATS_BATCH_BYTES || batch.length >= CHATS_BATCH_PAGES) await flush();
          if (held.has(head.threadId)) break;
          batch.push({ bot: head.bot, threadId: head.threadId, task: record(page.task) ? page.task : null, rows: page.rows, leaf: typeof page.leaf === "string" ? page.leaf : null,
            sent: record(kept.chats[head.threadId]), last: page.last, lastId: page.lastId,
            attachments: Array.isArray(page.attachments) ? page.attachments.filter((name) => typeof name === "string" && /^[A-Za-z0-9-]{1,80}\.[A-Za-z0-9]{1,10}$/u.test(name)) : [] });
          bytes += size;
        } else if (page.lastId) kept.chats[head.threadId] = { after: page.last, id: page.lastId };
        if (!page.more || !page.lastId) break;
        cursor = { after: page.last, id: page.lastId };
      }
    }
    await flush();
  }

  async function stampHeld(origin, session, theirs) {
    const listed = await localJson(scoped("/api/cloud-send/chats"));
    const kept = entry(origin);
    const cloudBots = new Set(theirs.items.filter((item) => item.kind === "bot" && item.id).map((item) => item.id));
    const threads = (Array.isArray(listed?.conversations) ? listed.conversations : []).filter((head) => record(head) && cloudBots.has(head.bot)
      && typeof head.threadId === "string" && /^[\w-]{1,200}$/u.test(head.threadId) && kept.chats[head.threadId] !== "removed").map((head) => head.threadId);
    let batch = [], ids = 0;
    const flush = async () => {
      if (!batch.length) return;
      const answer = await session.call("POST", "/api/cloud-send/chats/owner", { v: 1, conversations: batch });
      if (!answer.ok) throw new CloudSendError("refused", refusal(answer, "The other computer could not keep the chats' lines as yours."));
      batch = []; ids = 0;
    };
    for (const threadId of threads) {
      for await (const chunk of rowIdChunks(localJson, threadId)) {
        if (ids + chunk.ids.length > ROW_IDS || batch.length >= ROW_ID_CONVERSATIONS) await flush();
        batch.push({ threadId, ids: chunk.ids });
        ids += chunk.ids.length;
      }
    }
    await flush();
  }

  function remember(origin, ctx, after, keys = ctx.sentKeys) {
    const kept = entry(origin);
    const there = new Map(after.items.map((item) => [item.key, item]));
    for (const key of keys) {
      const mine = ctx.localItems.get(key), theirs = there.get(key);
      if (!mine || !theirs) continue;
      kept.sent[key] = { ...kept.sent[key] };
      for (const part of ctx.sentParts[key] ?? Object.keys(mine.parts)) kept.sent[key][part] = [mine.parts[part], theirs.parts[part] ?? EMPTY];
      delete kept.created[key];
      ctx.recorded.add(key);
    }
  }

  async function recordItem(ctx, key) {
    const keys = [...ctx.sentKeys].filter((sent) => !ctx.recorded.has(sent));
    if (!keys.length) return;
    const answer = await ctx.session.call("GET", scoped(`/api/cloud-send?item=${encodeURIComponent(key)}&move=1`));
    const after = answer.ok ? parseSendSummary(answer.body) : null;
    if (!after) return;
    remember(ctx.origin, ctx, after, keys);
    persist();
  }

  function settleCreating(origin, theirs) {
    const kept = entry(origin);
    const waiting = Object.keys(kept.creating ?? {});
    if (!waiting.length) return;
    const there = new Set(theirs.items.map((item) => item.key));
    for (const key of waiting) {
      if (there.has(key)) { kept.sent[key] ??= {}; kept.created[key] = true; }
      delete kept.creating[key];
    }
    persist();
  }

  const done = (ctx, key, parts = null) => { ctx.sentKeys.add(key); if (parts) ctx.sentParts[key] = parts; };
  function markCreated(ctx, key) {
    const kept = entry(ctx.origin);
    kept.sent[key] ??= {};
    kept.created[key] = true;
    delete kept.creating[key];
    persist();
  }

  async function localBots(ctx) {
    if (!ctx.bots) {
      const listed = await localJson("/api/bots?messages=0");
      ctx.bots = new Map((Array.isArray(listed?.bots) ? listed.bots : []).filter((bot) => record(bot) && typeof bot.id === "string").map((bot) => [bot.id, bot]));
    }
    return ctx.bots;
  }
  async function localSkills(ctx, botId) {
    if (!ctx.skillLists.has(botId)) {
      const listed = await localJson(`/api/bots/${botId}/skills`);
      ctx.skillLists.set(botId, new Map((Array.isArray(listed?.skills) ? listed.skills : []).filter((skill) => record(skill) && typeof skill.name === "string").map((skill) => [skill.name, skill])));
    }
    return ctx.skillLists.get(botId);
  }

  async function sendRow(ctx, row) {
    if (MOVE_KINDS.includes(row.kind)) { await kinds.sendKind(ctx, row); ctx.result.moved++; return done(ctx, row.key); }
    if (row.kind === "bot") return row.state === "only-here" ? addBot(ctx, row) : updateBot(ctx, row);
    if (row.kind === "skill") return sendSkill(ctx, row);
  }

  async function patchBot(ctx, bot, parts) {
    const refused = {};
    const whole = await ctx.session.call("PATCH", `/api/bots/${bot.id}`, botPatch(bot, parts, ctx.cloudBots));
    if (whole.ok) return refused;
    for (const part of parts) {
      const body = botPatch(bot, [part], ctx.cloudBots);
      if (!Object.keys(body).length) continue;
      const one = await ctx.session.call("PATCH", `/api/bots/${bot.id}`, body);
      if (!one.ok) refused[part] = refusal(one, "The other computer refused this setting.");
    }
    return refused;
  }

  async function sendPicture(ctx, bot) {
    const name = typeof bot.avatarUrl === "string" ? /^\/api\/attachments\/([A-Za-z0-9-]{1,80}\.(png|jpg|gif|webp))$/u.exec(bot.avatarUrl) : null;
    if (!name) return null;
    const bytes = await localBytes(`/api/attachments/${name[1]}`);
    if (!bytes) return "The picture could not be read on this computer.";
    const uploaded = await ctx.session.upload("/api/attachments", bytes, PICTURE_TYPES[name[2]]);
    const stored = typeof uploaded.body?.path === "string" ? uploaded.body.path.replaceAll("\\", "/").split("/").pop() : null;
    if (!uploaded.ok || !stored) return refusal(uploaded, "The other computer could not store the picture.");
    const set = await ctx.session.call("PATCH", `/api/bots/${bot.id}`, { avatarUrl: `/api/attachments/${stored}` });
    return set.ok ? null : refusal(set, "The other computer could not use the picture.");
  }

  async function addBot(ctx, row) {
    const bot = (await localBots(ctx)).get(row.id);
    if (!bot) throw new CloudSendError("gone", "This bot is no longer on this computer.");
    const model = record(bot.modelSelection) ? pick(bot.modelSelection, ["instanceId", "model", "effort", "variant"]) : null;
    const base = { id: bot.id, threadId: bot.threadId, name: bot.name, useDefaults: false };
    entry(ctx.origin).creating[row.key] = true;
    persist();
    let created = await ctx.session.call("POST", "/api/bots", { ...base, ...(model ? { modelSelection: model, requireAvailableModel: true } : {}) });
    let modelKept = Boolean(model) && created.ok;
    if (!created.ok && model && created.status === 400) {
      created = await ctx.session.call("POST", "/api/bots", base);
      modelKept = false;
    }
    if (!created.ok) throw new CloudSendError("refused", refusal(created, "The other computer could not add this bot."));
    ctx.cloudBots.add(bot.id);
    markCreated(ctx, row.key);
    const parts = Object.keys(BOT_PARTS).filter((part) => part !== "name" && (part !== "model" || modelKept));
    const refused = await patchBot(ctx, bot, parts);
    Object.assign(refused, await kinds.sendBotFields(ctx, bot.id, Object.keys(MOVE_BOT_PARTS)));
    const picture = await sendPicture(ctx, bot);
    if (picture) refused[PICTURE_PART] = picture;
    done(ctx, row.key);
    ctx.result.bots.push(bot.name);
    if ((!modelKept && model) || refused.model) ctx.result.notes.push({ kind: "model", bot: bot.name });
    if (Object.keys(refused).some((part) => part !== "model")) ctx.result.notes.push({ kind: "settings", bot: bot.name });
    for (const [key, item] of ctx.localItems) {
      if (item.kind !== "skill" || item.bot !== bot.id || ctx.planned.get(key)?.state !== "only-here") continue;
      try { await putSkill(ctx, bot.id, item.id, false); done(ctx, key); ctx.result.skills++; }
      catch (error) { ctx.result.failed.push({ key, kind: "skill", label: item.label, error: sentence(error?.message) ?? "It could not be sent." }); }
    }
  }

  async function updateBot(ctx, row) {
    const bot = (await localBots(ctx)).get(row.id);
    if (!bot) throw new CloudSendError("gone", "This bot is no longer on this computer.");
    const parts = row.parts ?? [];
    const fields = parts.filter((part) => part !== PICTURE_PART && !MOVE_BOT_PARTS[part]);
    const refused = fields.length ? await patchBot(ctx, bot, fields) : {};
    const moveParts = parts.filter((part) => MOVE_BOT_PARTS[part]);
    if (moveParts.length) Object.assign(refused, await kinds.sendBotFields(ctx, bot.id, moveParts));
    if (parts.includes(PICTURE_PART)) {
      const picture = await sendPicture(ctx, bot);
      if (picture) refused[PICTURE_PART] = picture;
    }
    done(ctx, row.key, parts);
    if (Object.keys(refused).length < parts.length) ctx.result.updatedBots.push(bot.name);
    if (refused.model) ctx.result.notes.push({ kind: "model", bot: bot.name });
    if (Object.keys(refused).some((part) => part !== "model")) ctx.result.notes.push({ kind: "settings", bot: bot.name });
  }

  async function putSkill(ctx, botId, name, replace) {
    const skill = (await localSkills(ctx, botId)).get(name);
    if (!skill) throw new CloudSendError("gone", "This skill is no longer on this computer.");
    const text = await localJson(`/api/bots/${botId}/skills/${name}`);
    if (typeof text?.text !== "string") throw new CloudSendError("local", "The skill could not be read on this computer.");
    const install = (from, body) => ctx.session.call("POST", `/api/bots/${botId}/skill-template`, {
      name, description: typeof from.description === "string" ? from.description.slice(0, 1024) : "", warnings: [],
      source: typeof from.source === "string" && from.source.trim() ? from.source.slice(0, 2000) : "this computer",
      text: body, enabled: from.enabled === true,
    });
    let previous = null;
    if (replace) {
      const listed = await ctx.session.call("GET", `/api/bots/${botId}/skills`);
      const own = await ctx.session.call("GET", `/api/bots/${botId}/skills/${name}`);
      const entry = Array.isArray(listed.body?.skills) ? listed.body.skills.find((candidate) => candidate?.name === name) : null;
      if (!own.ok || typeof own.body?.text !== "string" || !entry) throw new CloudSendError("refused", refusal(own, "The other computer's copy of this skill could not be read, so it was left as it is."));
      previous = { entry, text: own.body.text };
      const removed = await ctx.session.call("DELETE", `/api/bots/${botId}/skills/${name}`);
      if (!removed.ok) throw new CloudSendError("refused", refusal(removed, "The other computer could not replace this skill."));
    }
    const added = await install(skill, text.text);
    if (added.ok) return;
    if (previous) await install(previous.entry, previous.text).catch(() => null);
    throw new CloudSendError("refused", refusal(added, "The other computer could not add this skill."));
  }

  async function sendSkill(ctx, row) {
    const there = ctx.cloudItems.get(row.key);
    const parts = row.parts ?? [];
    if (there && parts.length === 1 && parts[0] === "on") {
      const skill = (await localSkills(ctx, row.bot)).get(row.id);
      const set = await ctx.session.call("PATCH", `/api/bots/${row.bot}/skills/${row.id}`, { enabled: skill?.enabled === true });
      if (!set.ok) throw new CloudSendError("refused", refusal(set, "The other computer could not switch this skill."));
    } else {
      if (!ctx.cloudBots.has(row.bot)) throw new CloudSendError("no_bot", "Its bot is not on the other computer.");
      await putSkill(ctx, row.bot, row.id, Boolean(there));
    }
    done(ctx, row.key, there && parts.length === 1 && parts[0] === "on" ? parts : null);
    ctx.result.skills++;
  }

  async function check() {
    const origin = cloud.origin();
    if (!origin) throw new CloudSendError("no_cloud", "This computer has no other computer to move to yet.");
    const kept = entry(origin);
    const session = await cloud.open().catch((error) => { throw new CloudSendError("session", sentence(error?.message) ?? "This app could not sign in to the other computer. Try again.", { cause: error }); });
    try {
      await assertTakesMove(session);
      const here = await localJson(scoped("/api/cloud-send/manifest"));
      const answer = await session.call("GET", scoped("/api/cloud-send/manifest"));
      if (!answer.ok) throw new CloudSendError("unreachable", refusal(answer, "The other computer did not answer. Try again."));
      const removed = new Set([...Object.entries(kept.off).filter(([, why]) => why === "removed").map(([key]) => key),
        ...Object.entries(kept.chats).filter(([, cursor]) => cursor === "removed").map(([threadId]) => threadId)]);
      const refused = new Set((kept.last?.result.failed ?? []).filter((failure) => failure.final === true).map((failure) => failure.key));
      const gaps = manifestGaps(here, answer.body, { sent: kept.sent, removed, skip: refused });
      if (!gaps) throw new CloudSendError("unreachable", "The other computer did not say what it has. Try again.");
      const bots = new Set((here.items ?? []).filter((item) => item.kind === "bot" && !removed.has(item.key) && !refused.has(item.key)).map((item) => item.id));
      const threads = (here.conversations ?? []).filter((head) => !removed.has(head.threadId) && bots.has(head.bot)).map((head) => head.threadId);
      const chats = await checkChats({ localJson, session, threads });
      const attachments = await missingAttachments(session, Array.isArray(here.attachments) ? here.attachments : []);
      const ok = checkPassed({ gaps, chats, attachments });
      // What the person knows things by, for what stayed behind (move-gaps.mjs): bots by name, and the bot
      // each conversation the check found short belongs to.
      const short = new Set([...gaps.conversations, ...gaps.settings, ...chats.filter((entry) => entry.missing || entry.unstamped || entry.path === "broken").map((entry) => entry.threadId)]);
      const names = ok ? {} : Object.fromEntries((here.items ?? []).filter((item) => item.kind === "bot" && item.id).map((item) => [item.id, item.label]));
      const owners = ok ? {} : Object.fromEntries((here.conversations ?? []).filter((head) => short.has(head.threadId)).map((head) => [head.threadId, head.bot]));
      return { ok, gaps, chats, attachments, names, owners };
    } finally {
      try { await session.close(); } catch {}
    }
  }

  return { send, check };
}
