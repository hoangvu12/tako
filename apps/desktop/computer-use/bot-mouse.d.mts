export interface BotMouse {
  /** Hops to a place, from `from` when it doesn't show yet; without `from` it stands there at once. A click is pressed on
   * arrival, a drag stays the dot on the way. */
  point(to: Place, how: { phase: "move" | "click" | "drag"; from?: Place; color: string; size: number; isCalm: boolean }): void;
  leave(): void;
  close(): void;
}
interface Place { x: number; y: number }
export declare function openBotMouse(host: HTMLElement): BotMouse;
