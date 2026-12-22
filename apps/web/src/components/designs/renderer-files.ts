import type { Design, DesignNode } from "../../../../../packages/shared/design/design";
import { filesOf, type DrawingFiles } from "../../../../../packages/shared/design-drawing/files";
import type { DesignRenderer, DesignView } from "./renderer";

export type ReadFile = (botId: string, file: string) => Promise<Uint8Array>;

function changedByEachArrival(node: DesignNode, files: DrawingFiles): DesignNode {
  const waitsFor = filesOf(node).filter((file) => !files.has(file)).join(" ");
  return waitsFor ? { ...node, waitsFor } as DesignNode : node;
}

export function drawnAsFilesArrive(renderer: Omit<DesignRenderer, "load">, files: DrawingFiles, read: ReadFile): DesignRenderer {
  const coming = new Map<string, Promise<void>>();
  let arrived = 0;
  let shown: { of: Design; arrived: number; design: Design } | undefined;
  let frame: { design: Design; view: DesignView } | undefined;
  let repaint = 0;
  let closed = false;

  function withMarks(design: Design): Design {
    if (shown?.of !== design || shown.arrived !== arrived) {
      const nodes = Object.fromEntries(Object.entries(design.nodes).map(([id, node]) => [id, changedByEachArrival(node, files)]));
      shown = { of: design, arrived, design: { ...design, nodes } };
    }
    return shown.design;
  }

  function paint(): void {
    if (frame) renderer.draw(withMarks(frame.design), frame.view);
  }

  async function bring(botId: string, file: string): Promise<void> {
    const bytes = await read(botId, file);
    if (closed) return;
    if (!files.has(file)) files.add(file, bytes);
    arrived += 1;
    cancelAnimationFrame(repaint);
    repaint = requestAnimationFrame(paint);
  }

  function load(design: Design): Promise<unknown> {
    const missing = new Set(Object.values(design.nodes).flatMap(filesOf).filter((file) => !files.has(file)));
    return Promise.all([...missing].map((file) => {
      const arrival = coming.get(file) ?? bring(design.botId, file).finally(() => coming.delete(file));
      coming.set(file, arrival);
      return arrival;
    }));
  }

  return {
    async load(design) {
      await load(design);
    },
    screens: (design) => renderer.screens(withMarks(design)),
    draw(design, view) {
      const isNew = design !== frame?.design;
      frame = { design, view };
      paint();
      if (isNew) load(design).catch((error: unknown) => console.warn("[designs] an image or a font could not be loaded", error));
    },
    close() {
      closed = true;
      cancelAnimationFrame(repaint);
      renderer.close();
    },
  };
}
