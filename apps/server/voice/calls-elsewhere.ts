import { PassThrough, type Readable, type Writable } from "node:stream";
import { z } from "zod";

import { CALL_ALIVE_MS, type CallFrame, type CallStart, type CallStartRefusal } from "../../../packages/shared/voice-call.ts";
import type { LiveCallState, LiveEndReason } from "../../../packages/shared/wire.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { sameCaller, type RequestAuth } from "../request-auth.ts";
import { endedWhileOpening } from "./call-errors.ts";
import { pageFrame, type SoundCall, type SoundPage } from "./sound-socket.ts";

const CALL_SOUND = "call-sound";
const CALL_HEADER = "x-tako-call";
const LONGEST_LINE = 4 * 1024 * 1024;
const fromPageSchema = z.union([z.string(), pageFrame, z.object({ type: z.enum(["alive", "left"]) })]);
const fromCallSchema = z.union([z.string(), z.custom<CallFrame>((said) => typeof Object(said).type === "string")]);

type Device = { id: string; name: string };
type Answer = { status: number; body: unknown };
type StartRefused = CallStartRefusal & { activeCall?: LiveCallState };
type Leaving = "hung-up" | "signed-out";
interface Caller { deviceId: string; auth: RequestAuth; phone: string | undefined }
interface Ringing extends Caller { callId?: string; over?: Leaving }
interface HangUp { deviceId: string; why: Leaving; telling: Promise<void> | null; heard: boolean }
type SoundOf = (callId: string, auth: RequestAuth) => ((page: SoundPage) => SoundCall) | null;

export interface CallsElsewhereDeps {
  ask(deviceId: string, method: string, path: string, body: object, auth?: RequestAuth): Promise<Answer>;
  callOn(deviceId: string): Promise<LiveCallState | null>;
  link: Pick<DeviceLink, "rawRequest">;
  self(): Device;
  nameOf(deviceId: string): string;
  broadcast(deviceId: string, call: LiveCallState): void;
}

function say(into: Writable, said: object | Uint8Array): void {
  if (into.writable) into.write(`${JSON.stringify(said instanceof Uint8Array ? Buffer.from(said).toString("base64") : said)}\n`);
}

function sayAlive(into: Writable): () => void {
  const alive = () => say(into, { type: "alive" });
  alive();
  const timer = setInterval(alive, CALL_ALIVE_MS);
  timer.unref();
  return () => clearInterval(timer);
}

function read<Said>(line: string, as: z.ZodType<Said>): Said | null {
  try { return as.parse(JSON.parse(line)); }
  catch { return null; }
}

function hear<Said>(from: Readable, as: z.ZodType<Said>, heard: (said: Said) => void, over: (how: "ended" | "lost") => void): void {
  let rest = "", ended = false;
  const silence = setTimeout(() => from.destroy(), 3 * CALL_ALIVE_MS);
  silence.unref();
  from.setEncoding("utf8");
  from.on("data", (chunk: string) => {
    silence.refresh();
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const said = read(line, as);
      if (said === null) return void from.destroy();
      heard(said);
    }
    if (rest.length > LONGEST_LINE) from.destroy();
  });
  from.on("end", () => { ended = true; });
  from.on("error", () => {});
  from.on("close", () => {
    clearTimeout(silence);
    over(ended ? "ended" : "lost");
  });
}

export function serveCallSound(link: Pick<DeviceLink, "handleRawRequest">, soundOf: SoundOf): void {
  link.handleRawRequest(CALL_SOUND, (req, res) => {
    const join = soundOf(String(req.headers[CALL_HEADER]), { kind: "loopback", scopes: ["admin"] });
    if (!join) {
      req.resume();
      return void res.writeHead(404).end();
    }
    res.writeHead(200, { "content-type": "application/octet-stream" });
    const stopAlive = sayAlive(res);
    const close = () => {
      stopAlive();
      res.end();
    };
    const call = join({ sound: (pcm) => say(res, pcm), tell: (frame) => say(res, frame), close });
    let left = false;
    hear(req, fromPageSchema, (frame) => {
      if (typeof frame === "string") call.sound(Buffer.from(frame, "base64"));
      else if (frame.type === "heard") call.heard(frame.turn, frame.ms);
      else if (frame.type === "pause") call.pause();
      else if (frame.type === "left") left = true;
    }, () => {
      close();
      call.gone(left);
    });
  });
}

export class CallsElsewhere {
  private readonly deps: CallsElsewhereDeps;
  private readonly running = new Map<string, LiveCallState>();
  private readonly carrying = new Map<Writable, string>();
  private readonly ringing = new Set<Ringing>();
  private readonly hungUp = new Map<string, HangUp>();
  private mine: (Caller & { callId: string; pageCame: boolean }) | null = null;

  constructor(deps: CallsElsewhereDeps) {
    this.deps = deps;
  }

  current(): LiveCallState | null {
    return this.running.values().next().value ?? null;
  }

  carriesSound(): boolean {
    return this.carrying.size > 0;
  }

  async start(device: Device, auth: RequestAuth, phone: string | undefined, asked: object): Promise<{ status: number; body: CallStart | StartRefused }> {
    await this.hangUpAgain(device.id);
    const running = this.current();
    const anotherPersons = this.mine !== null && this.mine.callId === running?.callId && !sameCaller(this.mine.auth, auth);
    if (running && (!this.running.has(device.id) || anotherPersons)) return { status: 409, body: { error: "A call is already running.", trouble: "busy", activeCall: running } };
    const ringing: Ringing = { deviceId: device.id, auth, phone };
    this.ringing.add(ringing);
    try {
      const { status, body } = await this.deps.ask(device.id, "POST", "/api/voice/call/start", { ...asked, calledFrom: this.deps.self() }, auth) as { status: number; body: CallStart | StartRefused };
      if (ringing.over) {
        if ("sound" in body) this.hangUp(device.id, body.call.callId, ringing.over);
        throw endedWhileOpening(ringing.over);
      }
      if ("quit" in body) return this.cannotReach(device, body.error);
      if ("need" in body && body.need?.kind === "engine") return { status, body: { ...body, device: device.name } };
      if (!("sound" in body)) return { status, body };
      const call = this.asSeenHere(device.id, body.call);
      this.mine = { callId: call.callId, deviceId: device.id, auth, phone, pageCame: false };
      this.running.set(device.id, call);
      return { status, body: { ...body, call } };
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (ringing.over) throw endedWhileOpening(ringing.over);
      return this.cannotReach(device, error.message);
    } finally {
      this.ringing.delete(ringing);
    }
  }

  leftUnheard(auth: RequestAuth): string | null {
    const { mine } = this;
    return mine && !mine.pageCame && this.running.get(mine.deviceId)?.callId === mine.callId && sameCaller(mine.auth, auth) ? mine.callId : null;
  }

  end(callId: string, why: Leaving = "hung-up"): LiveCallState | null {
    const deviceId = this.mine?.callId === callId ? this.mine.deviceId : [...this.running].find(([, call]) => call.callId === callId)?.[0];
    return deviceId ? this.hangUp(deviceId, callId, why) : null;
  }

  sessionRevoked(sessionId: string): void {
    this.signedOut(({ auth }) => auth.kind === "session" && auth.session.id === sessionId);
  }

  phoneRevoked(phone: string): LiveCallState | null {
    return this.signedOut((caller) => caller.phone === phone);
  }

  shutdown(): Promise<unknown> {
    for (const ringing of this.ringing) this.stopRinging(ringing, "hung-up");
    if (this.mine && this.running.get(this.mine.deviceId)?.callId === this.mine.callId) this.end(this.mine.callId);
    return Promise.all([...this.hungUp.values()].map(({ telling }) => telling));
  }

  told(deviceId: string, call: LiveCallState): void {
    const shown = this.asSeenHere(deviceId, call);
    if (call.status === "ended") {
      this.hungUp.delete(call.callId);
      if (this.running.get(deviceId)?.callId === call.callId) this.running.delete(deviceId);
      return this.deps.broadcast(deviceId, call.endReason === "shutdown" ? { ...shown, trouble: "bot-away", device: this.deps.nameOf(deviceId) } : shown);
    }
    if (this.hungUp.has(call.callId)) return;
    const left = this.leftBy(deviceId, call);
    if (left) return void this.hangUp(deviceId, call.callId, left);
    this.running.set(deviceId, shown);
    this.deps.broadcast(deviceId, shown);
  }

  async askAgain(deviceId: string): Promise<void> {
    const known = this.running.get(deviceId);
    const call = await this.deps.callOn(deviceId);
    for (const [callId, hungUp] of this.hungUp) if (hungUp.deviceId === deviceId && callId !== call?.callId) this.hungUp.delete(callId);
    if (call) this.told(deviceId, call);
    else if (known && this.running.get(deviceId) === known) this.forget(deviceId, known.callId, { endReason: "connection-lost" });
  }

  async hangUpAgain(deviceId: string): Promise<void> {
    await Promise.all([...this.hungUp].filter(([, one]) => one.deviceId === deviceId && !one.heard).map(([callId, one]) => one.telling ??= this.tell(callId, one)));
  }

  away(deviceId: string): void {
    const call = this.running.get(deviceId);
    if (call && ![...this.carrying.values()].includes(deviceId)) this.lose(deviceId, call.callId);
  }

  private hangUp(deviceId: string, callId: string, why: Leaving): LiveCallState | null {
    if (!this.hungUp.has(callId)) this.hungUp.set(callId, { deviceId, why, telling: null, heard: false });
    void this.hangUpAgain(deviceId);
    return this.forget(deviceId, callId, { endReason: why });
  }

  private async tell(callId: string, hungUp: HangUp): Promise<void> {
    const answer = await this.deps.ask(hungUp.deviceId, "POST", "/api/voice/call/end", { callId, why: hungUp.why }).catch(() => null);
    hungUp.heard = answer !== null && answer.status < 500;
    hungUp.telling = null;
  }

  private leftBy(deviceId: string, { callId, calledFrom }: LiveCallState): Leaving | undefined {
    if (calledFrom?.id !== this.deps.self().id || this.mine?.callId === callId) return undefined;
    const ringing = [...this.ringing].find((one) => one.deviceId === deviceId);
    if (!ringing) return "hung-up";
    ringing.callId = callId;
    return ringing.over;
  }

  private signedOut(who: (caller: Caller) => boolean): LiveCallState | null {
    for (const ringing of this.ringing) if (who(ringing)) this.stopRinging(ringing, "signed-out");
    return this.mine && who(this.mine) ? this.end(this.mine.callId, "signed-out") : null;
  }

  private stopRinging(ringing: Ringing, why: Leaving): void {
    ringing.over = why;
    if (ringing.callId) this.hangUp(ringing.deviceId, ringing.callId, why);
  }

  private asSeenHere(deviceId: string, { calledFrom = { id: deviceId, name: this.deps.nameOf(deviceId) }, ...call }: LiveCallState): LiveCallState {
    return calledFrom.id === this.deps.self().id ? call : { ...call, calledFrom };
  }

  private cannotReach(device: Device, error: string): { status: number; body: StartRefused } {
    return { status: 503, body: { error, trouble: "bot-away", device: device.name } };
  }

  soundOf: SoundOf = (callId, auth) => {
    const { mine } = this;
    if (mine?.callId !== callId || !sameCaller(mine.auth, auth)) return null;
    return (page) => {
      mine.pageCame = true;
      return this.passOnSound(mine.deviceId, callId, page);
    };
  };

  private passOnSound(deviceId: string, callId: string, page: SoundPage): SoundCall {
    const body = new PassThrough();
    const stopAlive = sayAlive(body);
    let over = false;
    this.carrying.set(body, deviceId);
    const finish = () => {
      over = true;
      stopAlive();
      body.end();
      this.carrying.delete(body);
    };
    const lost = () => {
      if (over) return;
      finish();
      page.tell({ type: "ended", trouble: "bot-away", device: this.deps.nameOf(deviceId) });
      page.close();
      this.lose(deviceId, callId);
    };
    const done = () => {
      if (over) return;
      finish();
      page.close();
    };
    const heard = (said: string | CallFrame) => {
      if (over) return;
      if (typeof said === "string") return page.sound(Buffer.from(said, "base64"));
      if (said.type === "ended" && said.quit) return lost();
      if (said.type !== "alive") page.tell(said);
    };
    this.deps.link.rawRequest(deviceId, CALL_SOUND, { headers: { [CALL_HEADER]: callId, "content-type": "application/octet-stream" }, body }).then((answer) => {
      if (answer.statusCode === 200) return hear(answer, fromCallSchema, heard, (how) => (how === "ended" ? done() : lost()));
      answer.resume();
      done();
    }, lost);
    return {
      sound: (pcm) => say(body, pcm),
      heard: (turn, ms) => say(body, { type: "heard", turn, ms }),
      pause: () => say(body, { type: "pause" }),
      gone: (left) => {
        if (over) return;
        if (left) say(body, { type: "left" });
        finish();
      },
    };
  }

  private lose(deviceId: string, callId: string): void {
    this.forget(deviceId, callId, { endReason: "connection-lost", trouble: "bot-away", device: this.deps.nameOf(deviceId) });
  }

  private forget(deviceId: string, callId: string, why: { endReason: LiveEndReason } & Pick<LiveCallState, "trouble" | "device">): LiveCallState | null {
    const call = this.running.get(deviceId);
    if (call?.callId !== callId) return null;
    this.running.delete(deviceId);
    const ended: LiveCallState = { ...call, status: "ended", ...why };
    this.deps.broadcast(deviceId, ended);
    return ended;
  }
}
