import { WebSocket, type RawData } from "ws";

import { ModelRefused, type CloseReason } from "./contract.ts";
import { closeSocket, withoutSecrets } from "./service-socket.ts";
import { SpokenLine, type LineEars } from "./spoken-line.ts";

export type { LineEars, PersonTurn, TellVoice, ToolAnswer } from "./spoken-line.ts";

export abstract class RelayLine extends SpokenLine {
  protected readonly ws: WebSocket;
  private failure: { why: CloseReason; detail: string } | null = null;
  private closing = false;

  constructor(ws: WebSocket, ears: LineEars, outputRate: number) {
    super(ears, outputRate);
    this.ws = ws;
    ws.on("message", (data, binary) => { if (!this.over) this.receive(data, binary); });
    ws.on("error", () => ws.terminate());
    ws.on("close", (code, reason) => this.ended(code, String(reason)));
  }

  protected abstract receive(data: RawData, binary: boolean): void;
  protected abstract closedBy(code: number, reason: string): CloseReason | ModelRefused;

  close(): void {
    if (this.closing || this.over) return;
    this.closing = true;
    closeSocket(this.ws);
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

  private ended(code: number, reason: string): void {
    if (this.over) return;
    if (!this.closing) this.log(`closed ${code} ${withoutSecrets(reason)}`.trimEnd());
    const cause = this.closing ? "done" : this.failure?.why ?? this.closedBy(code, reason);
    if (cause instanceof ModelRefused) return this.end({ why: cause.why, detail: cause.message, refusedModel: cause.model });
    this.end({ why: cause, ...(cause === "done" ? {} : { detail: this.failure?.detail ?? `closed ${code}` }) });
  }
}
