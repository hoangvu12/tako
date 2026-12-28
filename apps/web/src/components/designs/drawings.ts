import { openRenderer, type DesignRenderer } from "./renderer";

export interface Drawing {
  canvas: HTMLCanvasElement;
  renderer: DesignRenderer;
  onScreenBoxesChanged(): void;
}

const kept = new Map<string, Drawing>();

export async function openDrawing(canvas: HTMLCanvasElement, onScreenBoxesChanged: () => void): Promise<Drawing> {
  const renderer = await openRenderer(canvas, { onScreenBoxesChanged: () => drawing.onScreenBoxesChanged() });
  const drawing: Drawing = { canvas, renderer, onScreenBoxesChanged };
  return drawing;
}

export const keptDrawing = (designId: string): Drawing | undefined => kept.get(designId);

export function takeKeptDrawing(designId: string): Drawing | undefined {
  const drawing = kept.get(designId);
  kept.delete(designId);
  return drawing;
}

export function keepDrawing(designId: string, drawing: Drawing): void {
  kept.set(designId, drawing);
  queueMicrotask(closeAllButTheLastOnceTheNextIsTaken);
}

function closeAllButTheLastOnceTheNextIsTaken(): void {
  for (const [designId, { renderer }] of [...kept].slice(0, -1)) {
    kept.delete(designId);
    renderer.close();
  }
}
