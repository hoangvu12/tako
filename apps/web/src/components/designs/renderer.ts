import type { Design } from "../../../../../packages/shared/design/design";

export interface DesignView { x: number; y: number; zoom: number }

export interface DesignBox { x: number; y: number; w: number; h: number }

export interface DesignRenderer {
  /** Where each Screen is on the Canvas, after layout. */
  screens(design: Design): Map<string, DesignBox>;
  /** `view` is the Canvas point at the top left corner, and CSS pixels per Canvas pixel. */
  draw(design: Design, view: DesignView): void;
  close(): void;
}

export async function openRenderer(canvas: HTMLCanvasElement): Promise<DesignRenderer> {
  const context = canvas.getContext("2d")!;
  const screens = (design: Design) => new Map(design.screens.map((id) => {
    const { left = 0, top = 0, width = 390, height = 844 } = design.nodes[id]!;
    return [id, { x: Number(left), y: Number(top), w: Number(width), h: Number(height) }];
  }));
  return {
    screens,
    draw(design, { x, y, zoom }) {
      const scale = zoom * devicePixelRatio;
      canvas.width = canvas.clientWidth * devicePixelRatio;
      canvas.height = canvas.clientHeight * devicePixelRatio;
      context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
      for (const [id, box] of screens(design)) {
        context.fillStyle = String(design.nodes[id]!.background ?? "#ffffff");
        context.fillRect(box.x, box.y, box.w, box.h);
      }
    },
    close() {},
  };
}
