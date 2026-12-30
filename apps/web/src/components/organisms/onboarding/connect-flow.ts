import { installReasonOf } from "@/lib/install-failure";
import { friendlyError } from "@/lib/plain-error";
import { deviceSignInLink, isDeviceSignInCode, type DeviceSignInProvider } from "../../../../../../packages/shared/device-sign-in";
import { CHECKING, CONNECT_TIMEOUTS, connectsInApp, findIn, LOST_AFTER, POLL_MS, signInProvider, type ConnectDeps, type ConnectInstance, type ConnectStageName, type ConnectState, type ConnectTarget, type ConnectTimeouts, type FailReason, type WaitKind } from "./connect-stages";
import { droppedRequest, messageOf, signInIsOver, sleep, StageEnded, wakingError, watchInstall } from "./connect-requests";
import { SignInRelay } from "./sign-in-relay";
import { chatgptPlanLink, httpsLink, loopbackOf, type Loopback } from "./sign-in-links";

type StartAnswer = { auth: { phase: string; flowId?: string | null; authorizationUrl?: string | null; userCode?: string; message?: string; loopback?: Loopback }; sameMachine?: boolean };

const CANCEL_ANSWERED_WITHIN_MS = 10_000;
const INSTALL_RESUMES = 3;
const INSTALL_RESUME_MS = 2_000;

const STAGES: readonly string[] = ["waking", "preparing", "installing", "opening", "waiting", "confirming"];

type Listener = (state: ConnectState) => void;

export class ConnectFlow {
  state: ConnectState = { stage: "idle" };
  target: ConnectTarget | null = null;
  private instanceId = "";
  private flowId = "";
  private run = 0;
  private abort: AbortController | null = null;
  private listeners = new Set<Listener>();
  private readonly limits: ConnectTimeouts;
  private readonly deps: ConnectDeps;
  private pasteDone: ((code: string) => void) | null = null;
  private readonly relay: SignInRelay;

  constructor(deps: ConnectDeps) {
    this.deps = deps;
    this.limits = { ...CONNECT_TIMEOUTS, ...deps.timeouts };
    this.relay = new SignInRelay(deps.relay);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  get instance(): string { return this.instanceId; }

  get running(): boolean {
    return !["idle", "connected", "failed"].includes(this.state.stage);
  }

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  private set(next: ConnectState, run: number): void {
    if (run !== this.run) return;
    const before = this.state;
    this.state = next;
    if (before.stage !== next.stage || next.stage === "waiting") {
      const fields = { tile: this.target?.tile, instance: this.instanceId, from: before.stage };
      if (next.stage === "failed") this.deps.trail(next.reason === "timeout" ? "connect.timeout" : "connect.fail", { ...fields, stage: next.at, reason: next.reason });
      else if (next.stage === "connected") this.deps.trail("connect.done", { ...fields, reused: next.reused });
      else if (next.stage !== "idle") this.deps.trail("connect.stage", { ...fields, stage: next.stage,
        ...(next.stage === "waiting" ? { kind: next.kind, opened: next.opened, link: Boolean(next.link), code: Boolean(next.code) } : {}) });
    }
    for (const listener of this.listeners) listener(next);
  }

  start(target: ConnectTarget): void {
    if (this.running) this.cancel();
    this.target = target;
    const run = ++this.run;
    this.abort = new AbortController();
    void this.connect(run, this.abort.signal);
  }

  retry(): void {
    if (this.target) this.start(this.target);
  }

  async giveUp(): Promise<boolean> {
    const state = this.state;
    if (state.stage === "waiting") {
      const run = this.run;
      if (state.cancelFailed) this.set({ ...state, cancelFailed: undefined }, run);
      try {
        await this.askToCancel(this.instanceId, { flowId: state.flowId }, AbortSignal.timeout(CANCEL_ANSWERED_WITHIN_MS));
      } catch (cause) {
        if (!signInIsOver(cause)) {
          if (this.state.stage === "waiting") this.set({ ...this.state, cancelFailed: friendlyError(cause) }, run);
          return false;
        }
      }
      if (run !== this.run) return true;
    }
    this.cancel(state.stage === "waiting");
    return true;
  }

  cancel(serverKnows = false): void {
    const state = this.state;
    if (!this.running && state.stage !== "failed") return;
    const run = ++this.run;
    this.abort?.abort();
    this.abort = null;
    this.pasteDone = null;
    this.relay.close();
    if (state.stage === "waiting" && this.instanceId && !serverKnows) this.cancelOnServer(this.instanceId, { flowId: state.flowId });
    else if (state.stage === "opening" && this.instanceId) this.cancelOnServer(this.instanceId, { flowId: "", pending: true });
    if (this.running) this.deps.trail("connect.cancel", { tile: this.target?.tile, instance: this.instanceId, stage: state.stage });
    this.run = run;
    this.state = { stage: "idle" };
    for (const listener of this.listeners) listener(this.state);
  }

  async openAgain(): Promise<boolean> {
    const state = this.state;
    const link = state.stage === "waiting" || state.stage === "failed" ? state.link : null;
    if (!link) return false;
    const run = this.run;
    const opened = await this.deps.open(link).catch(() => false);
    this.deps.trail("connect.open", { tile: this.target?.tile, instance: this.instanceId, opened, again: true });
    const now = this.state;
    if (opened && now.stage === "waiting" && !now.opened) this.set({ ...now, opened: true }, run);
    return opened;
  }

  submit(code: string): void {
    if (this.state.stage === "waiting" && (this.state.kind === "paste" || this.state.kind === "redirect") && code.trim()) this.pasteDone?.(code.trim());
  }

  private askToCancel(instanceId: string, body: { flowId: string; pending?: true }, signal?: AbortSignal): Promise<unknown> {
    return this.deps.api(`/api/instances/${encodeURIComponent(instanceId)}/auth/cancel`, { method: "POST", body: JSON.stringify(body), ...(signal ? { signal } : {}) });
  }

  private cancelOnServer(instanceId: string, body: { flowId: string; pending?: true }): Promise<unknown> {
    return this.askToCancel(instanceId, body).catch(() => {});
  }

  private within<T>(stage: ConnectStageName, signal: AbortSignal, work: (stageSignal: AbortSignal) => Promise<T>): Promise<T> {
    const stageAbort = new AbortController();
    const relay = () => stageAbort.abort();
    signal.addEventListener("abort", relay, { once: true });
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { stageAbort.abort(); reject(new StageEnded("timeout")); }, this.limits[stage]);
      work(stageAbort.signal).then(resolve, reject).finally(() => {
        clearTimeout(timer);
        signal.removeEventListener("abort", relay);
      });
    });
  }

  private async awake<T>(run: number, signal: AbortSignal, back: ConnectState, request: () => Promise<T>): Promise<T> {
    const wakeUntil = this.now() + this.limits.waking;
    for (;;) {
      try {
        if (this.deps.waking?.()) throw Object.assign(new Error("waking"), { status: 503, body: { error: "waking" } });
        const answer = await request();
        if (this.state.stage === "waking") this.set(back, run);
        return answer;
      } catch (cause) {
        if (signal.aborted || !wakingError(cause)) throw cause;
        if (this.now() >= wakeUntil) throw new StageEnded("timeout", null, true);
        if (this.state.stage !== "waking") this.set({ stage: "waking", since: this.now() }, run);
        await sleep(3_000, signal);
      }
    }
  }

  private async connect(run: number, signal: AbortSignal): Promise<void> {
    const target = this.target!;
    const base = (id: string) => `/api/instances/${encodeURIComponent(id)}`;
    let link: string | null = null;
    let latest: readonly ConnectInstance[] = [];
    const read = async (onlyEngine?: string) => {
      latest = await this.deps.refresh(onlyEngine);
      return findIn(latest, target);
    };
    try {
      const preparing: ConnectState = { stage: "preparing", since: this.now() };
      this.set(this.deps.waking?.() ? { stage: "waking", since: this.now() } : preparing, run);

      let found = await this.awake(run, signal, preparing, () => this.within("preparing", signal, async (stageSignal) => {
        let now = await read();
        while (!now.reused && now.usable && CHECKING.test(now.usable.snapshot.reason ?? "")) {
          await sleep(1_000, stageSignal);
          now = await read();
        }
        return now;
      }));
      if (this.state.stage === "waking") this.set(preparing, run);
      if (found.reused) {
        this.instanceId = found.reused.instanceId;
        return this.set({ stage: "connected", reused: true }, run);
      }
      let instance = found.usable;
      if (!instance) {
        this.instanceId = found.first?.instanceId ?? "";
        throw new StageEnded("unavailable", found.first?.snapshot.authenticationUnavailableReason ?? found.first?.snapshot.reason ?? null);
      }
      this.instanceId = instance.instanceId;

      if (instance.snapshot.state !== "available") {
        const install = instance.install as { server?: { standalone?: { downloadBytes?: number } }; managed?: { downloadBytes?: number } } | undefined;
        const downloadBytes = install?.server?.standalone?.downloadBytes ?? install?.managed?.downloadBytes ?? null;
        let installing: ConnectState = { stage: "installing", since: this.now(), downloadBytes, progress: null };
        this.set(installing, run);
        const installId = instance.instanceId;
        await this.awake(run, signal, installing, () => this.within("installing", signal, async (stageSignal) => {
          const done = new AbortController();
          const watching = watchInstall(this.deps.api, `${base(installId)}/install`, AbortSignal.any([stageSignal, done.signal]), (progress) => {
            if (this.state.stage !== "installing") return;
            installing = { ...this.state, progress };
            this.set(installing, run);
          });
          try {
            for (let resumed = 0; ; resumed++) {
              try {
                return await this.deps.api(`${base(installId)}/install`, { method: "POST", signal: stageSignal });
              } catch (cause) {
                if (stageSignal.aborted || resumed >= INSTALL_RESUMES || !droppedRequest(cause)) throw cause;
                this.deps.trail("connect.install.resume", { tile: target.tile, instance: installId, resumed: resumed + 1 });
                await sleep(INSTALL_RESUME_MS, stageSignal);
                const now = await read(installId).catch(() => null);
                if (now && (now.reused || (now.usable ?? now.first)?.snapshot.state === "available")) return null;
              }
            }
          } finally {
            done.abort();
            await watching;
          }
        }));
        found = await read(installId);
        if (found.reused) return this.set({ stage: "connected", reused: false }, run);
        const now = found.usable ?? found.first;
        if (!now || now.snapshot.state !== "available") {
          throw new StageEnded("unavailable", now?.snapshot.authenticationUnavailableReason ?? now?.snapshot.reason ?? null);
        }
        instance = now;
        this.instanceId = instance.instanceId;
      }

      const signIns = [instance, ...target.candidates
        .filter((id) => id !== instance!.instanceId)
        .map((id) => latest.find((candidate) => candidate.instanceId === id))
        .filter((candidate): candidate is ConnectInstance => Boolean(candidate && candidate.snapshot.state === "available" && candidate.authentication && connectsInApp(candidate)))];
      let started: StartAnswer | null = null;
      const startOnce = (candidate: ConnectInstance, browser: boolean) => this.awake(run, signal, { stage: "opening", since: this.now() }, () => this.within("opening", signal,
        (stageSignal) => this.deps.api<StartAnswer>(`${base(candidate.instanceId)}/auth/start`, { method: "POST", body: JSON.stringify({ browser }), signal: stageSignal })));
      for (const [at, candidate] of signIns.entries()) {
        if (!candidate.authentication) continue;
        const opening: ConnectState = { stage: "opening", since: this.now() };
        this.set(opening, run);
        this.instanceId = candidate.instanceId;
        instance = candidate;
        try {
          started = await this.browserStart(candidate, this.relay.available, startOnce, signal);
          break;
        } catch (cause) {
          if ((cause as { status?: number }).status !== 403 || at === signIns.length - 1) throw cause;
          this.deps.trail("connect.fallback", { tile: target.tile, from: candidate.instanceId });
        }
      }
      if (!started) throw new StageEnded("unavailable");
      const { auth } = started;
      if (auth.phase === "succeeded") return await this.confirm(run, signal, target, false);
      if (auth.phase !== "waiting" || !auth.flowId) throw new StageEnded("error", auth.message ?? null);

      const method = instance.authentication!.method;
      const provider = signInProvider(instance.driverKind);
      const sameMachine = started.sameMachine === true;
      const loopback = auth.loopback && httpsLink(auth.loopback.authorizationUrl) ? auth.loopback
        : method === "browser" ? loopbackOf(auth.authorizationUrl) : null;
      const viaLoopback = Boolean(loopback && (sameMachine || await this.relay.open(loopback)));
      if (signal.aborted) { this.relay.close(); return; }
      const pasteBack = method === "browser" && !sameMachine && !viaLoopback;
      if (pasteBack) this.deps.trail("connect.fallback", { tile: target.tile, from: instance.instanceId, to: "redirect", port: loopback?.port ?? null });
      const code = !viaLoopback && method === "device-code" && isDeviceSignInCode(provider, auth.userCode) && auth.userCode ? auth.userCode : null;
      link = viaLoopback ? httpsLink(loopback!.authorizationUrl)
        : method === "browser-pkce" ? chatgptPlanLink(auth.authorizationUrl)
          : method === "paste-code" || method === "browser" ? httpsLink(auth.authorizationUrl)
            : deviceSignInLink(provider, auth.authorizationUrl, code ?? undefined);
      const kind: WaitKind = pasteBack ? "redirect" : viaLoopback ? (method === "browser" ? "callback" : "browser")
        : method === "browser-pkce" ? "browser" : method === "paste-code" ? "paste" : method === "browser" ? "callback" : "device";
      const manualOpen = instance.driverKind === "antigravityAgent" && kind === "paste" && Boolean(link);
      const opened = link && !code && !manualOpen ? await this.deps.open(link).catch(() => false) : false;
      if (signal.aborted) return;
      if (!manualOpen) this.deps.trail("connect.open", { tile: target.tile, instance: instance.instanceId, opened, again: false });
      this.flowId = auth.flowId;
      this.set({ stage: "waiting", since: this.now(), kind, flowId: auth.flowId, link, code, opened, ...(manualOpen ? { manualOpen: true } : {}) }, run);
      const waitingOn = instance;
      await this.within("waiting", signal, (stageSignal) => this.wait(run, stageSignal, waitingOn, auth.flowId!, kind, provider, target));
      this.relay.close();
      await this.confirm(run, signal, target, false);
    } catch (cause) {
      this.relay.close();
      if (signal.aborted || run !== this.run) return;
      const current = this.state.stage;
      const at = (cause instanceof StageEnded && cause.waking ? "waking" : STAGES.includes(current) ? current : "preparing") as ConnectStageName;
      const reason: FailReason = cause instanceof StageEnded ? cause.reason : "error";
      const message = cause instanceof StageEnded ? cause.detail : messageOf(cause);
      this.set({ stage: "failed", at, reason, message, link, ...(at === "installing" ? { installReason: installReasonOf(cause) } : {}) }, run);
      if (at === "waiting") this.cancelServerFlow();
    }
  }

  private async browserStart(candidate: ConnectInstance, browser: boolean, startOnce: (candidate: ConnectInstance, browser: boolean) => Promise<StartAnswer>, signal: AbortSignal): Promise<StartAnswer> {
    if (!browser || candidate.authentication?.method !== "device-code") return startOnce(candidate, browser);
    let answer: StartAnswer;
    try {
      answer = await startOnce(candidate, true);
    } catch (cause) {
      if (signal.aborted || (cause as { status?: number }).status === 403) throw cause;
      this.deps.trail("connect.fallback", { tile: this.target?.tile, from: candidate.instanceId, to: "device" });
      return startOnce(candidate, false);
    }
    const loopback = answer.auth.loopback;
    if (!loopback || answer.auth.phase !== "waiting" || answer.sameMachine || await this.relay.open(loopback)) return answer;
    if (answer.auth.flowId) await this.cancelOnServer(candidate.instanceId, { flowId: answer.auth.flowId });
    this.deps.trail("connect.fallback", { tile: this.target?.tile, from: candidate.instanceId, to: "device" });
    return startOnce(candidate, false);
  }

  private cancelServerFlow(): void {
    const state = this.state;
    if (state.stage !== "failed" || state.at !== "waiting" || !this.instanceId || !this.flowId) return;
    void this.cancelOnServer(this.instanceId, { flowId: this.flowId });
  }

  private async wait(run: number, signal: AbortSignal, instance: ConnectInstance, flowId: string, kind: WaitKind, provider: DeviceSignInProvider, target: ConnectTarget): Promise<void> {
    const base = `/api/instances/${encodeURIComponent(instance.instanceId)}`;
    if (kind === "paste" || kind === "redirect") return this.pasted(run, signal, base, flowId, kind, provider, target);
    const quiet = { relaying: false };
    const polling = new AbortController();
    const stopPolling = () => polling.abort();
    signal.addEventListener("abort", stopPolling, { once: true });
    const relayed = this.relay.passOn(signal, async (callbackUrl) => {
      quiet.relaying = true;
      this.set({ stage: "confirming", since: this.now() }, run);
      const done = await this.deps.api<{ location?: string }>(`${base}/auth/complete`, { method: "POST", body: JSON.stringify({ flowId, callbackUrl }), signal });
      return done?.location ?? null;
    });
    relayed.catch(() => {});
    try {
      await Promise.race([relayed, this.poll(run, polling.signal, base, flowId, kind, provider, target, quiet)]);
    } finally {
      polling.abort();
      signal.removeEventListener("abort", stopPolling);
    }
  }

  private async pasted(run: number, signal: AbortSignal, base: string, flowId: string, kind: "paste" | "redirect", provider: DeviceSignInProvider, target: ConnectTarget): Promise<void> {
    const polling = new AbortController();
    const stopPolling = () => polling.abort();
    signal.addEventListener("abort", stopPolling, { once: true });
    try {
      const byItself = this.poll(run, polling.signal, base, flowId, kind === "redirect" ? "callback" : "paste", provider, target, { relaying: false }).then(() => null);
      byItself.catch(() => {});
      for (;;) {
        const typed = new Promise<string>((resolve, reject) => {
          this.pasteDone = resolve;
          signal.addEventListener("abort", () => reject(new StageEnded("timeout")), { once: true });
        });
        const value = await Promise.race([typed, byItself]);
        this.pasteDone = null;
        if (value === null) return;
        const waiting = this.state;
        this.set({ stage: "confirming", since: this.now() }, run);
        const body = kind === "redirect" ? { flowId, callbackUrl: value } : { flowId, code: value };
        try {
          await this.deps.api(`${base}/auth/complete`, { method: "POST", body: JSON.stringify(body), signal });
          return;
        } catch (cause) {
          if (signal.aborted || (cause as { status?: number }).status !== 400 || waiting.stage !== "waiting") throw cause;
          this.set({ ...waiting, since: this.now(), problem: messageOf(cause) }, run);
        }
      }
    } finally {
      polling.abort();
      signal.removeEventListener("abort", stopPolling);
    }
  }

  private async poll(run: number, signal: AbortSignal, base: string, flowId: string, kind: WaitKind, provider: DeviceSignInProvider, target: ConnectTarget, quiet: { relaying: boolean }): Promise<void> {
    let missed = 0;
    for (;;) {
      await sleep(POLL_MS, signal);
      if (quiet.relaying) continue;
      try {
        if (kind === "callback") {
          if (findIn(await this.deps.refresh(), target).reused) return;
          missed = 0;
          continue;
        }
        const { auth } = await this.deps.api<{ auth: { phase: string; message?: string; userCode?: string; authorizationUrl?: string | null } }>(
          `${base}/auth/status?flowId=${encodeURIComponent(flowId)}`, { signal });
        missed = 0;
        if (auth.phase === "succeeded") return;
        if (auth.phase === "expired") throw new StageEnded("timeout");
        if (auth.phase !== "waiting") throw new StageEnded("error", auth.message ?? null);
        const state = this.state;
        if (state.stage === "waiting" && isDeviceSignInCode(provider, auth.userCode) && auth.userCode !== state.code) {
          this.set({ ...state, code: auth.userCode, link: deviceSignInLink(provider, auth.authorizationUrl, auth.userCode) ?? state.link }, run);
        }
      } catch (cause) {
        if (cause instanceof StageEnded || signal.aborted) throw cause;
        if (kind === "paste" && ((cause as { status?: number }).status === 404 || (cause as { status?: number }).status === 405)) {
          return new Promise<void>(() => {});
        }
        if (wakingError(cause)) continue;
        if (++missed >= LOST_AFTER) throw new StageEnded("lost");
      }
    }
  }

  private async confirm(run: number, signal: AbortSignal, target: ConnectTarget, reused: boolean): Promise<void> {
    if (this.state.stage !== "confirming") this.set({ stage: "confirming", since: this.now() }, run);
    await this.within("confirming", signal, async (stageSignal) => {
      for (;;) {
        const found = findIn(await this.deps.refresh(this.instanceId).catch(() => []), target);
        if (found.reused) return;
        await sleep(POLL_MS, stageSignal);
      }
    });
    this.set({ stage: "connected", reused }, run);
  }
}
