export const SERVER_LOOK_MS = 3_000;
const LOOK_AGAIN_MS = 1_000;

export async function serverAnswers(origin, fetchImpl, timeoutMs = SERVER_LOOK_MS) {
  try {
    const response = await fetchImpl(`${origin}/.well-known/tako/environment`, {
      cache: "no-store", redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" },
    });
    await response.body?.cancel?.().catch(() => {});
    return response.status < 500;
  } catch {
    return false;
  }
}

/** Whether `origin` answers within `withinMs`, looked at again every second until then. */
export async function serverAnswersWithin(origin, fetchImpl, { withinMs, timeoutMs = SERVER_LOOK_MS, everyMs = LOOK_AGAIN_MS, now = Date.now, sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const until = now() + withinMs, looks = Math.max(1, Math.floor(withinMs / everyMs) + 1);
  for (let look = 1; ; look++) {
    if (await serverAnswers(origin, fetchImpl, timeoutMs)) return true;
    // by the clock, and by count too, so a stopped clock never looks forever
    if (look >= looks || now() + everyMs > until) return false;
    await sleep(everyMs);
  }
}

export async function serverOpens(entry, { fetch: fetchImpl, dialog, forget, timeoutMs = SERVER_LOOK_MS }) {
  for (;;) {
    if (await serverAnswers(entry.origin, fetchImpl, timeoutMs)) return true;
    const { response } = await dialog.showMessageBox({
      title: "Tako", type: "warning", buttons: ["Try again", "Remove from list", "Cancel"], defaultId: 0, cancelId: 2,
      message: `${entry.name} isn't answering`,
      detail: `Nothing answers at ${new URL(entry.origin).host}. If that server is gone for good, remove it from your list. Your bots elsewhere aren't affected.`,
    });
    if (response === 1) { await forget(entry.id); return false; }
    if (response !== 0) return false;
  }
}

export async function newServerReach(link, { fetch: fetchImpl, dialog, timeoutMs = SERVER_LOOK_MS }) {
  const host = new URL(link.origin).host;
  for (;;) {
    if (await serverAnswers(link.origin, fetchImpl, timeoutMs)) return "open";
    const { response } = await dialog.showMessageBox({
      title: "Tako", type: "warning", buttons: ["Try again", "Keep in list", "Cancel"], defaultId: 0, cancelId: 2,
      message: `${host} isn't answering yet`,
      detail: "Nothing answered at that address. Check it's typed right and the server is running. You can keep it in your list and open it once it's up.",
    });
    if (response === 1) return "keep";
    if (response !== 0) return "cancel";
  }
}
