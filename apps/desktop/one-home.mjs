import { failureCode, failureOf, rateLimited } from "./move-failure.mjs";
import { gapKey, gapSummary, stayedBehind } from "./move-gaps.mjs";

export { rateLimited };

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const sentence = (value) => (typeof value === "string" && value.trim() ? value.trim().replace(/\s+/gu, " ").slice(0, 300) : null);

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const QUIET_MS = 30_000;
const BUSY_POLL_MS = 5_000;
/** The longest a timer waits before it looks again: longer ones overflow Node's timers. */
const LONGEST_WAIT_MS = 6 * HOUR;
export const CHECK_PASSES = 3;
/** A failure while this computer's server is frozen: lifted, and tried again in an hour, then twice as long after each
 * one that follows, up to FROZEN_RETRY_MAX_MS, so a move that keeps failing does not stop this computer every hour. */
export const FROZEN_RETRY_MS = HOUR;
export const FROZEN_RETRY_MAX_MS = 12 * HOUR;
export const INCOMPLETE = "Some things didn't arrive yet. It tries again by itself, and if they still can't go, the rest moves without them and you'll see what stayed here.";
export const COPY_RETRY_MS = [2 * MINUTE, 5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR];
export const FAILING_LINE_MS = DAY;
/** The failures that only say the other side didn't answer. */
const NOT_ANSWERED = new Set(["unanswered", "unreachable"]);
const RETRYABLE_STATUSES = new Set([401, 403, 408, 425, 429]);
const refusedForGood = (status) => Number.isInteger(status) && status >= 400 && status < 500 && !RETRYABLE_STATUSES.has(status);
/** At most this many of the things a move could not carry are named on its line. */
const NAMED_MAX = 5;
const PHASES = new Set(["copy", "wait", "freeze", "final", "check", "switch", "done"]);
const FROZEN = new Set(["freeze", "final", "check"]);
const AWAY = new Set(["switch", "done"]);
/** The phases a restart of this app would cut into: from the wait for the quiet moment to the switch. */
const CUT_SHORT = new Set(["wait", ...FROZEN, "switch"]);
const AUTOMATION = /^(routine|call|webhook|app-event):([\w-]{1,128})$/u;

/** At most this many ids of a kind in the log line. */
const LOGGED_IDS = 10;
const ID = /^[\w-]{1,200}$/u;
/** Rooms and conversations are named by their ids, never their names: what a person can be asked about, nothing they wrote. */
const IDS_OF = { rooms: (entry) => entry?.id, conversations: (entry) => entry, settings: (entry) => entry };
const named = (ids) => {
  const kept = ids.filter((id) => typeof id === "string" && ID.test(id));
  return kept.length ? ` (${kept.slice(0, LOGGED_IDS).join(", ")}${kept.length > LOGGED_IDS ? `, ${kept.length - LOGGED_IDS} more` : ""})` : "";
};

/** What a check found missing, by kind and count, and the rooms and conversations by id: "3 rooms (r1, r2, r3), 1 memory". */
export function missingOf(report) {
  const counts = Object.entries(record(report?.gaps) ? report.gaps : {}).flatMap(([kind, list]) => (Array.isArray(list) && list.length
    ? [`${list.length} ${kind}${IDS_OF[kind] ? named(list.map(IDS_OF[kind])) : ""}`] : []));
  const chats = (Array.isArray(report?.chats) ? report.chats : []).filter((entry) => entry.missing || entry.unstamped || entry.path === "broken");
  const secrets = (report?.secrets?.differs?.length ?? 0) + (report?.secrets?.missing?.length ?? 0);
  return [...counts, ...(chats.length ? [`${chats.length} chat paths${named(chats.map((entry) => entry.threadId))}`] : []), ...(report?.attachments?.length ? [`${report.attachments.length} attachments`] : []),
    ...(secrets ? [`${secrets} credentials`] : [])].join(", ") || "something";
}

/** A move's stage: a freeze that finds work under way goes back to waiting, which is the same wait. */
const stageOf = (phase) => (phase === "freeze" ? "wait" : phase);
/** A failure of the move's own, with the code it is reported by. */
const tagged = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

/** A journal read back, kept to its known shape; null when there is none. */
export function parseJournal(value) {
  if (!record(value) || value.v !== 1 || !PHASES.has(value.phase) || !record(value.cloud) || typeof value.cloud.origin !== "string" || typeof value.cloud.account !== "string") return null;
  return value;
}

export const awayIn = (journal) => AWAY.has(journal?.phase ?? "");

/** How one automation is switched on, over the routes its own page uses. */
export function switchOn(key) {
  const match = AUTOMATION.exec(key);
  if (!match) return null;
  const [, kind, id] = match;
  if (kind === "routine") return { method: "PATCH", route: `/api/routines/${id}`, body: { enabled: true } };
  // A call is on when it has a next time: saving it again works that out from its schedule.
  if (kind === "call") return { method: "PATCH", route: `/api/calendar-calls/${id}`, body: {} };
  if (kind === "webhook") return { method: "PATCH", route: `/api/webhooks/${id}`, body: { enabled: true } };
  return { method: "PATCH", route: `/api/app-triggers/${id}`, body: { enabled: true } };
}

/** Each automation a manifest lists, by key, and whether it is on. */
export function automationsOn(manifest) {
  return Object.fromEntries((Array.isArray(manifest?.automations) ? manifest.automations : [])
    .filter((entry) => record(entry) && typeof entry.key === "string" && AUTOMATION.test(entry.key) && typeof entry.on === "boolean").map((entry) => [entry.key, entry.on]));
}

export function arrivedCounts(here, there) {
  const keys = new Set((there?.items ?? []).map((item) => item.key));
  const items = (here?.items ?? []).filter((item) => keys.has(item.key));
  const count = (...kinds) => items.filter((item) => kinds.includes(item.kind)).length;
  const threads = new Set((there?.conversations ?? []).map((head) => head.threadId));
  const automations = new Set((there?.automations ?? []).map((entry) => entry.key));
  return {
    bots: count("bot"), skills: count("skill", "imported-skill", "library-skill"), logins: count("login"), onePassword: count("1password") > 0,
    chats: (here?.conversations ?? []).filter((head) => threads.has(head.threadId)).length,
    routines: (here?.automations ?? []).filter((entry) => entry.key.startsWith("routine:") && automations.has(entry.key)).length,
  };
}

export function createOneHome(deps) {
  const now = deps.now ?? Date.now;
  const timers = deps.timers ?? { set: (work, ms) => { const timer = setTimeout(work, ms); timer.unref?.(); return timer; }, clear: (timer) => clearTimeout(timer) };
  const log = deps.log ?? (() => {});
  let running = null, again = false, timer = null, closed = false, waitingFor = null, waitingWhat = null;
  const copyRetry = Array.isArray(deps.copyRetryMs) && deps.copyRetryMs.length ? deps.copyRetryMs : COPY_RETRY_MS;
  const copyWait = (tries) => copyRetry[Math.min(Math.max(tries, 1) - 1, copyRetry.length - 1)];
  const launchedAt = now(), launchGraceMs = deps.launchGraceMs ?? 0;
  let ranOnce = false;
  /** Nothing answered there right after launch, as while a tunnel is still opening. */
  const justLaunched = (error) => launchGraceMs > 0 && now() - launchedAt < launchGraceMs && NOT_ANSWERED.has(failureCode(error, "copy"));

  const read = () => parseJournal(deps.journal.read());
  const publish = () => { try { deps.onChange?.(view()); } catch {} };
  /** Each stage the journal enters is dated (`phaseAt`), so how long a move has stood still is known after a relaunch too. */
  const write = (journal) => {
    const next = journal && stageOf(read()?.phase) !== stageOf(journal.phase) ? { ...journal, phaseAt: now() } : journal;
    deps.journal.write(next);
    publish();
    return next;
  };
  const anotherServer = (journal) => { const cloud = deps.cloud(); return Boolean(journal && cloud && cloud.account !== journal.cloud.account); };
  const later = (ms) => {
    if (closed) return;
    if (timer) timers.clear(timer);
    timer = timers.set(() => { timer = null; void kick(); }, Math.min(LONGEST_WAIT_MS, Math.max(250, ms)));
  };

  function view() {
    if (anotherServer(read())) return null;
    const seen = phaseView(), place = read()?.cloud?.name;
    return seen && typeof place === "string" ? { ...seen, place } : seen;
  }

  function phaseView() {
    const journal = read();
    if (!journal || journal.told) return null;
    if (journal.phase === "done") return { phase: "done", ...(Number.isSafeInteger(journal.doneAt) ? { at: journal.doneAt } : {}), ...(journal.counts ? { counts: journal.counts } : {}), phone: journal.phone === true,
      ...(journal.left?.length ? { left: journal.left } : {}), ...(journal.stayed?.length ? { stayed: journal.stayed } : {}) };
    const sent = deps.send.snapshot?.();
    const running = sent?.running;
    const chats = journal.phase === "copy" && running?.phase === "chats" && running.progress ? { done: running.progress.done, total: running.progress.total } : null;
    if (journal.phase === "copy" && journal.updating && !running) return { phase: "copy", updating: true };
    // A check that found things missing pass after pass is said at once, with what did not go: waiting helps none of it.
    const failing = journal.failingSince && (journal.failure?.code === "incomplete" || now() - journal.failingSince >= FAILING_LINE_MS) ? { error: journal.error ?? null } : null;
    const items = failing ? notCarried(sent, false) : [];
    const phase = FROZEN.has(journal.phase) || journal.phase === "switch" ? "finishing" : journal.phase;
    const waits = phase === "wait" && waitingFor !== null ? { waitingFor, ...(waitingWhat ? { waitingWhat } : {}) } : {};
    return { phase, ...(chats ? { chats } : {}), ...waits, ...(failing ? { failing: { ...failing, ...(items.length ? { items } : {}) } } : {}) };
  }

  function notCarried(sent, onlyFinal) {
    const failed = sent?.whole?.result?.failed;
    return (Array.isArray(failed) ? failed : []).filter((entry) => typeof entry?.label === "string" && (!onlyFinal || entry.final === true))
      .slice(0, NAMED_MAX).map((entry) => ({ label: entry.label, error: sentence(entry.error) ?? "It did not move." }));
  }

  /** Lifts this computer's freeze; true once it is lifted. */
  async function thaw(journal) {
    try { await deps.local.unfreeze(); } catch (error) { log(`one home: could not lift the freeze yet (${error?.message ?? error})`); later(MINUTE); return false; }
    const { thaw: _, ...rest } = journal;
    write(rest);
    return true;
  }

  async function failed(journal, error, frozen) {
    const said = sentence(error?.message) ?? "The server did not answer.";
    log(`one home: ${journal.phase} failed (${said})`);
    const early = justLaunched(error);
    const tries = early ? journal.tries ?? 0 : (journal.tries ?? 0) + 1;
    const hourly = frozen && !rateLimited(error) && !early;
    const frozenTries = hourly ? (journal.frozenTries ?? 0) + 1 : journal.frozenTries;
    const wait = hourly ? Math.min(FROZEN_RETRY_MAX_MS, FROZEN_RETRY_MS * 2 ** Math.min(frozenTries - 1, 8)) : copyWait(early ? 1 : tries);
    // A check's gaps are kept by key, so the next check can tell whether sending again carried any of them.
    const next = write({ ...journal, phase: "copy", passes: 0, tries, frozenTries, error: said, failingSince: journal.failingSince ?? now(), failure: failureOf(error, journal.phase, journal.failure, now()),
      gapKey: typeof error?.gapKey === "string" ? error.gapKey : undefined, gaps: typeof error?.gaps === "string" ? error.gaps : undefined,
      retryAt: now() + wait, hourly: hourly || undefined, ...(frozen ? { thaw: true } : {}) });
    if (frozen) await thaw(next);
    return null;
  }

  async function copy(journal) {
    waitingFor = waitingWhat = null;
    try { await deps.reach?.(); await deps.send.move(); }
    catch (error) { return error?.code === "outdated" ? updating(journal, error) : failed({ ...journal, updating: undefined }, error, false); }
    return write({ ...journal, phase: "wait", retryAt: undefined, hourly: undefined, updating: undefined });
  }

  function updating(journal, error) {
    log(`one home: the move waits for the server to update (${sentence(error?.message) ?? "too old"})`);
    const tries = (journal.tries ?? 0) + 1;
    write({ ...journal, phase: "copy", updating: true, tries, retryAt: now() + copyWait(tries) });
    return null;
  }

  async function wait(journal) {
    const quietFor = now() - (deps.lastInput?.() ?? 0);
    if (quietFor < QUIET_MS) { later(QUIET_MS - quietFor); return null; }
    // Never frozen for a place that isn't answering: the pass after the freeze would only fail.
    if (deps.reach) { try { await deps.reach(); } catch (error) { return failed({ ...journal, phase: "copy" }, error, false); } }
    // The journal says "freeze" before the server is frozen: a crash in between resumes frozen, never forgotten.
    return freeze(write({ ...journal, phase: "freeze" }));
  }

  async function freeze(journal) {
    let answer;
    try { answer = await deps.local.freeze(journal.cloud.origin); }
    catch (error) { return failed(journal, error, true); }
    if (record(answer) && typeof answer.busy === "string") {
      // The server names what holds the move, and lets go of anything that is not a turn answering now within half an
      // hour (apps/server/move-waits.ts), so this poll ends by itself.
      waitingFor = answer.busy;
      waitingWhat = typeof answer.what === "string" ? answer.what : null;
      write({ ...journal, phase: "wait" });
      later(BUSY_POLL_MS);
      return null;
    }
    waitingFor = waitingWhat = null;
    return write({ ...journal, phase: "final", frozenAt: now() });
  }

  async function final(journal) {
    try { await deps.reach?.(); await deps.send.move({ final: true }); }
    catch (error) { return failed(journal, error, true); }
    return write({ ...journal, phase: "check", passes: 1 });
  }

  /** What arrived, against what is here. What sending again three times carried none of, which the try before this one
   * also ended without (by the same gaps, or by any for a journal from before gaps were kept), never will go: it stays on
   * this computer, the rest moves, and the done line says what stayed (`stuck`). Anything else fails, and goes again. */
  async function check(journal) {
    let passes = journal.passes ?? 1, first = null, stuck = null;
    try {
      for (let report = await deps.send.check(); report?.ok !== true; report = await deps.send.check()) {
        log(`one home: the check found ${missingOf(report)} missing`);
        const key = gapKey(report);
        first ??= key;
        if (passes >= CHECK_PASSES) {
          const again = journal.failure?.code === "incomplete" && (journal.gapKey === undefined || journal.gapKey === key);
          // Only what can be named stays behind: a check that can't say what it misses fails as before.
          if (key === first && again && (stuck = stayedBehind(report)).length) { log(`one home: moving on without what never arrived (${gapSummary(report)})`); break; }
          throw tagged(INCOMPLETE, "incomplete", { gapKey: key, gaps: gapSummary(report) });
        }
        await deps.send.move({ final: true });
        passes += 1;
        write({ ...journal, passes });
      }
    } catch (error) { return failed({ ...journal, passes }, error, true); }
    let counts = null;
    try {
      const session = await deps.session();
      try { counts = arrivedCounts(await deps.local.json("/api/cloud-send/manifest"), (await session.call("GET", "/api/cloud-send/manifest")).body); }
      finally { await session.close().catch(() => {}); }
    } catch {}
    return write({ ...journal, phase: "switch", passes, checkedAt: now(), ...(counts ? { counts } : {}), ...(stuck?.length ? { stuck } : {}) });
  }

  async function switchOver(journal) {
    const manifest = await deps.local.json("/api/cloud-send/manifest").catch(() => null);
    const switches = { ...deps.send.switches(), ...automationsOn(manifest) };
    const switched = { ...journal.switched };
    const refused = { ...(record(journal.refused) ? journal.refused : {}) };
    let session;
    try {
      session = await deps.session();
      for (const [key, on] of Object.entries(switches)) {
        const change = on && !switched[key] ? switchOn(key) : null;
        if (!change) continue;
        const answer = await session.call(change.method, change.route, change.body);
        if (!answer.ok && answer.status !== 404) {
          if (!refusedForGood(answer.status)) throw tagged(sentence(answer.body?.error) ?? "The server did not switch on an automation.", "switch_refused", { status: answer.status });
          log(`one home: the server refused to switch on ${key} (${answer.status}); it stays off there`);
          refused[key] = sentence(answer.body?.error) ?? "The server did not switch it on.";
        }
        switched[key] = true;
        write({ ...journal, switched, ...(Object.keys(refused).length ? { refused } : {}) });
      }
      const computer = sentence((await deps.local.json("/api/cloud-connections").catch(() => null))?.computer?.label) ?? "this computer";
      const webhooks = Object.keys(switches).flatMap((key) => (key.startsWith("webhook:") ? [key.slice("webhook:".length)] : []));
      const arrived = await session.call("POST", "/api/cloud-send/arrived", { v: 1, computer, webhooks, place: journal.cloud.name });
      if (!arrived.ok) throw tagged(sentence(arrived.body?.error) ?? "The server did not finish the move.", "switch_refused", { status: arrived.status });
    } catch (error) {
      log(`one home: switching over goes on later (${error?.message ?? error})`);
      const next = write({ ...journal, switched, ...(Object.keys(refused).length ? { refused } : {}), error: sentence(error?.message) ?? undefined, retryAt: now() + 2 * MINUTE,
        failingSince: journal.failingSince ?? now(), failure: failureOf(error, "switch", journal.failure, now()) });
      later(next.retryAt - now());
      return null;
    } finally { await session?.close().catch(() => {}); }
    const sent = deps.send.snapshot?.();
    const labels = new Map((Array.isArray(manifest?.items) ? manifest.items : []).map((item) => [item?.key, sentence(item?.label)]));
    const switchedOff = Object.entries(refused).slice(0, NAMED_MAX).map(([key, error]) => ({ label: labels.get(key) ?? "An automation", error: `It arrived switched off. ${error}` }));
    const left = [...notCarried(sent, true), ...(Array.isArray(journal.stuck) ? journal.stuck : []), ...switchedOff];
    const stayed = (sent?.whole?.result?.notes ?? []).filter((note) => note?.kind === "stayed" && typeof note.connection === "string").slice(0, NAMED_MAX)
      .map((note) => ({ name: note.connection, ...(typeof note.needs === "string" ? { needs: note.needs } : {}) }));
    const done = write({ ...journal, phase: "done", switched, doneAt: now(), version: deps.version ?? null, phone: deps.phone?.paired() === true, ...(left.length ? { left } : {}), ...(stayed.length ? { stayed } : {}),
      error: undefined, failingSince: undefined, retryAt: undefined, tries: undefined, failure: undefined, frozenTries: undefined, gapKey: undefined, gaps: undefined, stuck: undefined, refused: undefined });
    await settle(done);
    deps.openHome?.();
    return null;
  }

  async function settle(journal) {
    if (journal.phoneStopped) return journal;
    try {
      if (journal.phone) await deps.phone?.stop();
      return write({ ...journal, phoneStopped: true });
    } catch (error) { log(`one home: the phone link stops later (${error?.message ?? error})`); return journal; }
  }

  async function steady(journal, waiting) {
    const next = await settle(journal);
    if (waiting || !deps.version || next.version === deps.version || deps.ownCopy?.() === false) return;
    try { await deps.send.move({ final: true }); write({ ...next, version: deps.version, retryAt: undefined }); }
    catch (error) {
      const soon = NOT_ANSWERED.has(failureCode(error, "final"));
      log(`one home: the top-up waits ${soon ? "a minute" : "an hour"} (${error?.message ?? error})`);
      write({ ...next, retryAt: now() + (soon ? MINUTE : HOUR) });
      later(soon ? MINUTE : HOUR);
    }
  }

  async function run() {
    let journal = read();
    const cloud = deps.cloud();
    // Right after launch a place that only hadn't answered is tried again at once: it was likely this app starting.
    const relaunched = !ranOnce && launchGraceMs > 0 && NOT_ANSWERED.has(journal?.failure?.code);
    ranOnce = true;
    if (anotherServer(journal)) {
      if (FROZEN.has(journal.phase)) await failed(journal, tagged("Another server is chosen as home.", "other_account"), true);
      return;
    }
    if (!journal) {
      if (!cloud || cloud.ended) return;
      // A frozen server with no move under way is one this app no longer knows about: it is never lifted blindly.
      const held = await deps.local.frozen().then((frozen) => (frozen ? "this computer is frozen with no move under way" : null), () => "this computer's server did not say whether it is frozen");
      if (held) { log(`one home: ${held}`); return; }
      journal = write({ v: 1, phase: "copy", cloud: { origin: cloud.origin, account: cloud.account, name: cloud.name }, startedAt: now() });
    }
    if (journal.thaw && !(await thaw(journal))) return;
    journal = read() ?? journal;
    const waiting = journal.retryAt > now() && !relaunched;
    if (journal.phase === "done") return void await steady(journal, waiting);
    if (!cloud) return;
    if (journal.phase !== "switch" && cloud.ended) {
      if (FROZEN.has(journal.phase) && !(await thaw({ ...journal, thaw: true }))) return;
      deps.journal.write(null);
      publish();
      return;
    }
    if ((journal.phase === "copy" || journal.phase === "switch") && waiting) { later(journal.retryAt - now()); return; }
    for (let step = 0; journal && step < 12 && !closed; step++) {
      if (anotherServer(journal)) { if (FROZEN.has(journal.phase)) await failed(journal, tagged("Another server is chosen as home.", "other_account"), true); break; }
      if (journal.phase === "copy") journal = await copy(journal);
      else if (journal.phase === "wait") journal = await wait(journal);
      else if (journal.phase === "freeze") journal = await freeze(journal);
      else if (journal.phase === "final") journal = await final(journal);
      else if (journal.phase === "check") journal = await check(journal);
      else if (journal.phase === "switch") journal = await switchOver(journal);
      else break;
    }
    const after = read();
    if (after?.phase === "copy" && after.retryAt) later(after.retryAt - now());
  }

  async function kick() {
    if (closed) return;
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        try { await run(); } catch (error) { log(`one home: ${error?.message ?? error}`); later(MINUTE); }
      } while (again && !closed);
    })().finally(() => { running = null; publish(); });
    return running;
  }

  return {
    kick,
    view,
    away: () => awayIn(read()),
    /** Settles once no run of the move is going, or after `withinMs`; true when none is. */
    async idle(withinMs) {
      let timeout = null;
      const waited = new Promise((resolve) => { timeout = timers.set(() => resolve(false), withinMs); });
      const ran = running ? await Promise.race([running.then(() => true, () => true), waited]) : true;
      timers.clear(timeout);
      return ran && !running && !deps.send.snapshot?.()?.running;
    },
    /** A move or a send under way that restarting this app would cut into. */
    busy: () => Boolean(running) || Boolean(deps.send.snapshot?.()?.running) || CUT_SHORT.has(read()?.phase ?? ""),
    /** Try again, after a day of failing: now, not at the next hourly try. */
    retry() {
      const journal = read();
      if (journal?.phase === "copy" || journal?.phase === "switch") write({ ...journal, retryAt: undefined, hourly: undefined });
      return kick();
    },
    /** The copy failed and waits to go again: what it said, and when (`retryAt`); null otherwise. */
    trouble() {
      const journal = read();
      if (!journal || journal.phase !== "copy" || journal.updating || !Number.isSafeInteger(journal.retryAt) || !journal.error) return null;
      return { error: journal.error, retryAt: journal.retryAt };
    },
    seen() {
      const journal = read();
      if (journal?.phase === "done" && !journal.told) write({ ...journal, told: true });
      return view();
    },
    close() { closed = true; if (timer) timers.clear(timer); },
  };
}
