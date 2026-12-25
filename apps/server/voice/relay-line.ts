import { WebSocket, type RawData } from "ws";

import type { CallLine, CloseReason, SayUpdate, ServiceEvent, Speed } from "./contract.ts";
import { closeSocket } from "./service-socket.ts";

/** How long a service gets to begin its reply before something else may be said. */
const REPLY_MS = 3_000;

interface VoiceTurn { readonly id: string; text: string }
export interface PersonTurn { readonly id: string; text: string; answered: boolean }

export interface LineEars {
  on(event: ServiceEvent): void;
  log(line: string): void;
}

/** A relayed call over one WebSocket: whose turn it is, and what waits for a pause. */
export abstract class RelayLine implements CallLine {
  protected readonly ws: WebSocket;
  protected readonly on: (event: ServiceEvent) => void;
  protected readonly log: (line: string) => void;
  protected voiceTurn: VoiceTurn | null = null;
  private readonly bytesPerMs: number;
  private turns = 0;
  protected personTurn: PersonTurn | null = null;
  private personTalking = false;
  private replyDue = 0;
  private playsUntil = 0;
  private readonly waiting: Array<() => void> = [];
  private pause: ReturnType<typeof setTimeout> | null = null;
  private failure: { why: CloseReason; detail: string } | null = null;
  private closing = false;
  private over = false;

  constructor(ws: WebSocket, { on, log }: LineEars, outputRate: number) {
    this.ws = ws;
    this.on = on;
    this.log = log;
    this.bytesPerMs = outputRate * Int16Array.BYTES_PER_ELEMENT / 1000;
    ws.on("message", (data, binary) => { if (!this.over) this.receive(data, binary); });
    ws.on("error", () => ws.terminate());
    ws.on("close", (code, reason) => this.ended(code, String(reason)));
  }

  abstract sound(pcm: Uint8Array): void;
  abstract took(jobId: string): void;
  abstract note(text: string): void;
  abstract change(patch: { voice?: string; speed?: Speed; language?: string }): "now" | "next-call";
  protected abstract speak(update: SayUpdate): void;
  protected abstract receive(data: RawData, binary: boolean): void;
  protected abstract closedBy(code: number, reason: string): CloseReason;

  heard(_turnId: string, _ms: number): void {}

  say(update: SayUpdate): void {
    const speak = () => {
      this.replyDue = Date.now() + REPLY_MS;
      this.speak(update);
    };
    if (update.when === "now") speak();
    else this.atAPause(speak);
  }

  close(): void {
    if (this.closing || this.over) return;
    this.closing = true;
    closeSocket(this.ws);
  }

  protected atAPause(then: () => void): void {
    this.waiting.push(then);
    this.nextInPause();
  }

  protected send(name: string, message: object): void {
    if (this.over || this.ws.readyState !== WebSocket.OPEN) return;
    this.log(`out ${name}`);
    this.ws.send(JSON.stringify(message));
  }

  protected sendSound(data: Uint8Array | string): void {
    if (!this.over && this.ws.readyState === WebSocket.OPEN) this.ws.send(data, { binary: typeof data !== "string" });
  }

  protected fail(why: CloseReason, detail: string): void {
    this.failure = { why, detail };
    closeSocket(this.ws);
  }

  protected voiceSounds(pcm: Buffer): void {
    const { id } = this.openVoice();
    this.playsUntil = Math.max(this.playsUntil, Date.now()) + pcm.length / this.bytesPerMs;
    this.on({ type: "sound", turnId: id, pcm });
  }

  /** `text` is the whole turn so far. */
  protected voiceSays(text: string): void {
    const turn = this.openVoice();
    turn.text = text;
    this.on({ type: "voice-words", turnId: turn.id, text: text.trim(), final: false });
  }

  protected voiceDone(): void {
    const turn = this.voiceTurn;
    if (!turn) return this.nextInPause();
    this.voiceTurn = null;
    const text = turn.text.trim();
    if (text) this.on({ type: "voice-words", turnId: turn.id, text, final: true });
    this.on({ type: "voice-stopped", turnId: turn.id });
    this.nextInPause();
  }

  /** Cuts the voice: only for speech the service itself stops for. */
  protected personStarts(): PersonTurn {
    if (this.personTalking && this.personTurn) return this.personTurn;
    const cut = this.voiceTurn;
    this.voiceTurn = null;
    this.playsUntil = 0;
    this.personTalking = true;
    this.settlePerson();
    const turn = this.newPersonTurn();
    this.on({ type: "person-started" });
    if (cut) this.on({ type: "cut-off", turnId: cut.id });
    return turn;
  }

  protected personStops(): void {
    if (!this.personTalking) return;
    this.personTalking = false;
    this.replyDue = Date.now() + REPLY_MS;
    this.on({ type: "person-stopped" });
    this.nextInPause();
  }

  /** `text` is the whole turn so far. */
  protected personSays(text: string, { turn = this.personTurn ?? this.newPersonTurn(), final = false }: { turn?: PersonTurn; final?: boolean } = {}): void {
    turn.text = text;
    turn.answered ||= final;
    const words = text.trim();
    if (words) this.on({ type: "person-words", turnId: turn.id, text: words, final: turn.answered });
  }

  protected settlePerson(): void {
    const turn = this.personTurn;
    if (!turn || turn.answered) return;
    turn.answered = true;
    const text = turn.text.trim();
    if (text) this.on({ type: "person-words", turnId: turn.id, text, final: true });
  }

  /** How much of the sound sent on is still to be heard. */
  protected get playsForMs(): number {
    return Math.max(0, this.playsUntil - Date.now());
  }

  protected get quiet(): boolean {
    return !this.voiceTurn && !this.playsForMs;
  }

  protected newPersonTurn(): PersonTurn {
    this.personTurn = { id: `person-${++this.turns}`, text: "", answered: false };
    return this.personTurn;
  }

  private openVoice(): VoiceTurn {
    if (!this.voiceTurn) {
      this.personStops();
      this.settlePerson();
      this.replyDue = 0;
      this.voiceTurn = { id: `voice-${++this.turns}`, text: "" };
    }
    return this.voiceTurn;
  }

  private nextInPause(): void {
    if (this.pause) clearTimeout(this.pause);
    this.pause = null;
    if (this.over || !this.waiting.length || this.voiceTurn || this.personTalking) return;
    const wait = Math.max(this.playsUntil, this.replyDue) - Date.now();
    if (wait <= 0) {
      this.waiting.shift()!();
      return this.nextInPause();
    }
    this.pause = setTimeout(() => this.nextInPause(), wait);
    this.pause.unref();
  }

  private ended(code: number, reason: string): void {
    if (this.over) return;
    if (this.pause) clearTimeout(this.pause);
    this.settlePerson();
    this.over = true;
    const why = this.closing ? "done" : this.failure?.why ?? this.closedBy(code, reason);
    this.on({ type: "closed", why, ...(why === "done" ? {} : { detail: this.failure?.detail ?? `closed ${code}` }) });
  }
}
