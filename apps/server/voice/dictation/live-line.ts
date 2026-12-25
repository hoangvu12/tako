import { WebSocket } from "ws";

import type { CallRefused } from "../contract.ts";
import { closeSocket, jsonIn } from "../service-socket.ts";
import type { DictationEvent, DictationLine } from "./contract.ts";

export type Trouble = Extract<DictationEvent, { type: "failed" }>["why"];

/** What a dictation page is told for a refusal; a session that ran out is the service's doing. */
export const troubleOf = (why: CallRefused["why"]): Trouble => why === "expired" ? "service" : why;

export const languageOf = (language: string): string | undefined => language === "auto" ? undefined : language.toLowerCase().split("-")[0];

const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\u3001\u3002\uff01\uff0c\uff1f]$/u;

/** Pieces of speech as one text; Chinese and Japanese put no space between them. */
export const joined = (pieces: readonly string[]): string => pieces.map((piece) => piece.trim()).filter(Boolean)
  .reduce((text, piece) => text + (text && !UNSPACED.test(text) ? " " : "") + piece, "");

/** A take over a service's own socket, heard as the person speaks. */
export abstract class LiveLine<Message> implements DictationLine {
  protected readonly ws: WebSocket;
  private readonly on: (event: DictationEvent) => void;
  /** In the order they were spoken. */
  private readonly pieces = new Map<string | number, { text: string; settled: boolean }>();
  protected finishing = false;
  private over = false;

  constructor(ws: WebSocket, on: (event: DictationEvent) => void) {
    this.ws = ws;
    this.on = on;
    ws.on("message", (data) => {
      const message = this.over ? null : jsonIn<Message>(data);
      if (message) this.receive(message);
    });
    ws.on("error", () => ws.terminate());
    ws.on("close", (code, reason) => {
      if (this.finishing) this.done();
      else this.fail(code === 1006 ? "network" : this.closedBy(String(reason)));
    });
  }

  abstract sound(pcm: Uint8Array): void;
  protected abstract askForTheRest(): void;
  protected abstract receive(message: Message): void;
  protected abstract closedBy(reason: string): Trouble;

  finish(): void {
    if (this.finishing || this.over) return;
    this.finishing = true;
    this.askForTheRest();
  }

  cancel(): void {
    this.over = true;
    closeSocket(this.ws);
  }

  protected send(message: object | Uint8Array): void {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    if (message instanceof Uint8Array) this.ws.send(message, { binary: true });
    else this.ws.send(JSON.stringify(message));
  }

  protected heard(piece: string | number, text: string, settled: boolean): void {
    this.pieces.set(piece, { text, settled });
    const all = [...this.pieces.values()], loose = all.findIndex((one) => !one.settled);
    const fixed = loose < 0 ? all : all.slice(0, loose), faint = loose < 0 ? [] : all.slice(loose);
    this.on({ type: "words", settled: joined(fixed.map((one) => one.text)), loose: joined(faint.map((one) => one.text)) });
  }

  protected textOf(piece: string): string {
    return this.pieces.get(piece)?.text ?? "";
  }

  protected done(): void {
    this.end({ type: "done", text: joined([...this.pieces.values()].map(({ text }) => text)) });
  }

  protected fail(why: Trouble): void {
    this.end({ type: "failed", why });
  }

  private end(event: DictationEvent): void {
    if (this.over) return;
    this.cancel();
    this.on(event);
  }
}
