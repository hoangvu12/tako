import { AUTOMATION_KINDS, BOT_PARTS, EMPTY, MOVE_BOT_PARTS, MOVE_KINDS, PICTURE_PART, itemKey, list, parseSendSummary, pendingRows, planSend, record, sentence } from "./cloud-send-parts.mjs";
import { createMoveKinds, mergeRoutines } from "./cloud-send-kinds.mjs";
import { checkChats, checkPassed, manifestGaps, missingAttachments, rowIdChunks } from "./cloud-send-check.mjs";

const CHATS_BATCH_BYTES = 4 * 1024 * 1024;
const CHATS_BATCH_PAGES = 40;
const ATTACHMENT_NAMES = 2000;
const ROW_IDS = 10_000;
const ROW_ID_CONVERSATIONS = 200;
const PICTURE_TYPES = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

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

export function parseSendState(value) {
  const clouds = {};
  if (record(value?.clouds)) {
    for (const [origin, entry] of Object.entries(value.clouds)) {
      if (!/^https?:\/\/[^/\s]+$/u.test(origin) || !record(entry)) continue;
      clouds[origin] = {
        sent: record(entry.sent) ? entry.sent : {},
        off: record(entry.off) ? Object.fromEntries(Object.entries(entry.off).filter(([, why]) => why === "removed")) : {},
        chats: record(entry.chats) ? Object.fromEntries(Object.entries(entry.chats).filter(([threadId, cursor]) => /^[\w-]{1,200}$/u.test(threadId)
          && (cursor === "removed" || (record(cursor) && Number.isSafeInteger(cursor.after) && typeof cursor.id === "string")))) : {},
        created: record(entry.created) ? Object.fromEntries(Object.entries(entry.created).filter(([key, on]) => key.startsWith("bot:") && on === true)) : {},
        creating: record(entry.creating) ? Object.fromEntries(Object.entries(entry.creating).filter(([key, on]) => key.startsWith("bot:") && on === true)) : {},
        files: record(entry.files) ? Object.fromEntries(Object.entries(entry.files).filter(([path, sha]) => typeof sha === "string" && /^[a-f0-9]{64}$/u.test(sha) && path.length <= 4096)) : {},
        failed: [],
      };
    }
  }
  return { v: 1, clouds };
}

export function createCloudSend({ local, cloud, store, bot }) {
  let saved = parseSendState(safeRead(store));
  const scoped = (route) => `${route}${route.includes("?") ? "&" : "?"}bot=${bot}`;
  const SUMMARY = scoped("/api/cloud-send?move=1");

  function safeRead(source) { try { return source.read(); } catch { return null; } }
  function persist() { try { store.write(saved); } catch {} }
  const entry = (origin) => (saved.clouds[origin] ??= { sent: {}, off: {}, chats: {}, created: {}, creating: {}, files: {}, failed: [] });
  async function localJson(route) {
    const response = await local(route);
    if (!response.ok) throw new Error("Tako on this computer did not answer. Try again in a moment.");
    return response.json();
  }
  async function localBytes(route) {
    const response = await local(route);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  }
  const kinds = createMoveKinds({ localJson, localBytes, entry, persist, refusal, scoped });

  function plan(origin, mine, theirs) {
    const kept = entry(origin);
    const planned = planSend({ local: mine, cloud: theirs, sent: kept.sent, off: kept.off, force: Object.keys(kept.created) });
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
    if (!origin) throw new Error("This computer has no other computer to move to yet.");
    const kept = entry(origin);
    const mine = parseSendSummary(await localJson(SUMMARY));
    if (!mine) throw new Error("Tako on this computer did not answer. Try again in a moment.");
    const result = { failed: [] };
    const latest = await sendItems(origin, mine, result);
    kept.failed = result.failed;
    persist();
    plan(origin, mine, latest);
    return { result };
  }

  async function sendItems(origin, mine, result) {
    const session = await cloud.open();
    try {
      const before = await session.call("GET", SUMMARY);
      const theirs = before.ok ? parseSendSummary(before.body) : null;
      if (!theirs) throw new Error(refusal(before, "The other computer did not answer. Try again."));
      settleCreating(origin, theirs);
      const planned = planPass(origin, mine, theirs);
      const rows = pendingRows(planned);
      const cloudBots = new Set(theirs.items.filter((item) => item.kind === "bot" && item.id).map((item) => item.id));
      const localItems = new Map(mine.items.map((item) => [item.key, item]));
      const cloudItems = new Map(theirs.items.map((item) => [item.key, item]));
      const ctx = { origin, session, result, cloudBots, localItems, cloudItems, planned: new Map(planned.rows.map((row) => [row.key, row])), bots: null,
        sentKeys: new Set(), sentParts: {}, recorded: new Set() };
      const order = { bot: 0, "tracked-tasks": 1 };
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
      try {
        const listed = await listedChats(latest);
        await sendChatRows(origin, session, listed, result);
        await stampHeld(origin, session, listed.heads);
      } catch (error) { result.failed.push({ key: "chats", kind: "chats", label: "Chats", error: sentence(error?.message) ?? "The chats could not be added." }); }
      try { await kinds.moveSettings(ctx); }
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

  async function listedChats(theirs) {
    const listed = await localJson(scoped("/api/cloud-send/chats"));
    const cloudBots = new Set(theirs.items.filter((item) => item.kind === "bot" && item.id).map((item) => item.id));
    return { dataDir: typeof listed?.dataDir === "string" ? listed.dataDir : "", heads: list(listed?.conversations).filter((head) => record(head) && cloudBots.has(head.bot)
      && typeof head.threadId === "string" && /^[\w-]{1,200}$/u.test(head.threadId) && Number.isSafeInteger(head.last) && typeof head.lastId === "string") };
  }

  async function sendChatRows(origin, session, { dataDir, heads }, result) {
    const kept = entry(origin);
    const ready = heads.filter((head) => {
      const cursor = kept.chats[head.threadId];
      return !head.busy && cursor !== "removed" && kept.off[itemKey.bot(head.bot)] !== "removed" && (!cursor || cursor.after !== head.last || cursor.id !== head.lastId);
    });
    const held = new Set();
    let batch = [], bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const names = [...new Set(batch.flatMap((page) => page.attachments))];
      for (let i = 0; i < names.length; i += ATTACHMENT_NAMES) {
        const asked = names.slice(i, i + ATTACHMENT_NAMES);
        const checked = await session.call("POST", "/api/cloud-send/chats/attachments", { names: asked });
        if (!checked.ok) throw new Error(refusal(checked, "The other computer could not take the chats' attachments."));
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
          if (!stored.ok) throw new Error(refusal(stored, "The other computer could not take an attachment of the chats."));
        }
      }
      const answer = await session.call("POST", "/api/cloud-send/chats", { v: 1, dataDir,
        conversations: batch.map(({ bot, threadId, task, rows, leaf, sent }) => ({ bot, threadId, task, rows, leaf, sent })) });
      if (!answer.ok) throw new Error(refusal(answer, "The other computer could not add the chats."));
      const accepted = new Set(Array.isArray(answer.body?.accepted) ? answer.body.accepted : []);
      const removed = new Set(Array.isArray(answer.body?.removed) ? answer.body.removed : []);
      for (const page of batch) {
        if (accepted.has(page.threadId) && typeof page.lastId === "string") kept.chats[page.threadId] = { after: page.last, id: page.lastId };
        else {
          held.add(page.threadId);
          if (removed.has(page.threadId) && page.sent) kept.chats[page.threadId] = "removed";
        }
      }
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

  async function stampHeld(origin, session, heads) {
    const kept = entry(origin);
    const threads = heads.filter((head) => kept.chats[head.threadId] !== "removed").map((head) => head.threadId);
    let batch = [], ids = 0;
    const flush = async () => {
      if (!batch.length) return;
      const answer = await session.call("POST", "/api/cloud-send/chats/owner", { v: 1, conversations: batch });
      if (!answer.ok) throw new Error(refusal(answer, "The other computer could not keep the chats' lines as yours."));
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
  async function sendRow(ctx, row) {
    if (MOVE_KINDS.includes(row.kind)) { await kinds.sendKind(ctx, row); return done(ctx, row.key); }
    return row.state === "only-here" ? addBot(ctx, row) : updateBot(ctx, row);
  }

  async function patchBot(ctx, bot, parts) {
    const patch = (body) => ctx.session.call("PATCH", `/api/bots/${bot.id}`, body);
    if ((await patch(botPatch(bot, parts, ctx.cloudBots))).ok) return;
    for (const part of parts) {
      const body = botPatch(bot, [part], ctx.cloudBots);
      if (Object.keys(body).length) await patch(body);
    }
  }

  async function sendPicture(ctx, bot) {
    const name = typeof bot.avatarUrl === "string" ? /^\/api\/attachments\/([A-Za-z0-9-]{1,80}\.(png|jpg|gif|webp))$/u.exec(bot.avatarUrl) : null;
    const bytes = name && await localBytes(`/api/attachments/${name[1]}`);
    if (!bytes) return;
    const uploaded = await ctx.session.upload("/api/attachments", bytes, PICTURE_TYPES[name[2]]);
    const stored = typeof uploaded.body?.path === "string" ? uploaded.body.path.replaceAll("\\", "/").split("/").pop() : null;
    if (uploaded.ok && stored) await ctx.session.call("PATCH", `/api/bots/${bot.id}`, { avatarUrl: `/api/attachments/${stored}` });
  }

  async function addBot(ctx, row) {
    const bot = (await localBots(ctx)).get(row.id);
    if (!bot) throw new Error("This bot is no longer on this computer.");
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
    if (!created.ok) throw new Error(refusal(created, "The other computer could not add this bot."));
    ctx.cloudBots.add(bot.id);
    markCreated(ctx, row.key);
    const parts = Object.keys(BOT_PARTS).filter((part) => part !== "name" && (part !== "model" || modelKept));
    await patchBot(ctx, bot, parts);
    await kinds.sendBotFields(ctx, bot.id, Object.keys(MOVE_BOT_PARTS));
    await sendPicture(ctx, bot);
    done(ctx, row.key);
  }

  async function updateBot(ctx, row) {
    const bot = (await localBots(ctx)).get(row.id);
    if (!bot) throw new Error("This bot is no longer on this computer.");
    const parts = row.parts ?? [];
    const fields = parts.filter((part) => part !== PICTURE_PART && !MOVE_BOT_PARTS[part]);
    if (fields.length) await patchBot(ctx, bot, fields);
    const moveParts = parts.filter((part) => MOVE_BOT_PARTS[part]);
    if (moveParts.length) await kinds.sendBotFields(ctx, bot.id, moveParts);
    if (parts.includes(PICTURE_PART)) await sendPicture(ctx, bot);
    done(ctx, row.key, parts);
  }

  async function check() {
    const origin = cloud.origin();
    if (!origin) throw new Error("This computer has no other computer to move to yet.");
    const kept = entry(origin);
    const session = await cloud.open();
    try {
      const here = await localJson(scoped("/api/cloud-send/manifest"));
      const answer = await session.call("GET", scoped("/api/cloud-send/manifest"));
      if (!answer.ok) throw new Error(refusal(answer, "The other computer did not answer. Try again."));
      const removed = new Set([...Object.entries(kept.off).filter(([, why]) => why === "removed").map(([key]) => key),
        ...Object.entries(kept.chats).filter(([, cursor]) => cursor === "removed").map(([threadId]) => threadId)]);
      const refused = new Set(kept.failed.filter((failure) => failure.final === true).map((failure) => failure.key));
      const gaps = manifestGaps(here, answer.body, { sent: kept.sent, removed, skip: refused });
      if (!gaps) throw new Error("The other computer did not say what it has. Try again.");
      const bots = new Set((here.items ?? []).filter((item) => item.kind === "bot" && !removed.has(item.key) && !refused.has(item.key)).map((item) => item.id));
      const threads = (here.conversations ?? []).filter((head) => !removed.has(head.threadId) && bots.has(head.bot)).map((head) => head.threadId);
      const chats = await checkChats({ localJson, session, threads });
      const attachments = await missingAttachments(session, Array.isArray(here.attachments) ? here.attachments : []);
      return { ok: checkPassed({ gaps, chats, attachments }) };
    } finally {
      try { await session.close(); } catch {}
    }
  }

  return { send, check };
}
