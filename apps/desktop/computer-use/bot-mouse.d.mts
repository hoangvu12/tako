export interface BotMouse {
  point(to: Place, how: { phase: "move" | "click" | "drag"; from?: Place; color: string; size: number; isCalm: boolean }): void;
  leave(): void;
  close(): void;
}
interface Place { x: number; y: number }
export declare function openBotMouse(host: HTMLElement): BotMouse;
