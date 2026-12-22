import type { Canvas, CanvasKit, Image, Surface } from "canvaskit-wasm";
import type { DesignBox } from "./renderer";
import { LARGEST_SMALL_PICTURE_SCALE, touch, type PixelSize, type Place } from "./renderer-place";

const SIDE = 512;
const TILE_BYTES = SIDE * SIDE * 4;
const MOST_SHRUNK = 2.5;
const MOST_STRETCHED = 2;

interface Tile { scale: number; area: DesignBox; image: Image; lastFrame: number }

export interface Cell { name: string; scale: number; column: number; row: number; area: DesignBox }

export const mostBytesToCover = ({ width, height }: PixelSize): number => (Math.ceil(width / SIDE) + 1) * (Math.ceil(height / SIDE) + 1) * TILE_BYTES;

export function createTiles(CK: CanvasKit, drawCanvas: (target: Canvas, area: DesignBox, place: Place) => void) {
  const tiles = new Map<string, Tile>();
  const replacing = new CK.Paint();
  replacing.setBlendMode(CK.BlendMode.Src);
  let frame = 0;

  function drop(name: string, { image }: Tile): void {
    image.delete();
    tiles.delete(name);
  }

  function put(target: Canvas, { scale, area, image }: Tile, place: Place): void {
    const left = place.x + area.x * place.scale, top = place.y + area.y * place.scale, side = area.w * place.scale;
    const filter = scale === place.scale ? CK.FilterMode.Nearest : CK.FilterMode.Linear;
    target.drawImageRectOptions(image, CK.XYWHRect(0, 0, SIDE, SIDE), CK.LTRBRect(left, top, left + side, top + side), filter, CK.MipmapMode.None, replacing);
  }

  function forgetAll(): void {
    for (const [name, tile] of tiles) drop(name, tile);
  }

  return {
    cover(place: Place, { width, height }: PixelSize, scale: number): { cells: Cell[]; area: DesignBox } {
      const side = SIDE * (place.scale / scale), sideOnCanvas = SIDE / scale;
      const [left, top] = [place.x, place.y].map((start) => Math.floor(-start / side)) as [number, number];
      const columns = Math.ceil((width - place.x) / side) - left, rows = Math.ceil((height - place.y) / side) - top;
      const cells = Array.from({ length: columns * rows }, (_, i): Cell => {
        const column = left + (i % columns), row = top + Math.floor(i / columns);
        return { name: `${scale}/${column}/${row}`, scale, column, row, area: { x: column * sideOnCanvas, y: row * sideOnCanvas, w: sideOnCanvas, h: sideOnCanvas } };
      });
      const fromMiddle = ({ column, row }: Cell) => Math.hypot(place.x + (column + 0.5) * side - width / 2, place.y + (row + 0.5) * side - height / 2);
      return { cells: cells.sort((a, b) => fromMiddle(a) - fromMiddle(b)), area: { x: left * sideOnCanvas, y: top * sideOnCanvas, w: columns * sideOnCanvas, h: rows * sideOnCanvas } };
    },
    has: ({ name }: Cell): boolean => tiles.has(name),
    draw(surface: Surface, { name, scale, column, row, area }: Cell): void {
      const paper = surface.makeSurface({ ...surface.imageInfo(), width: SIDE, height: SIDE });
      const canvas = paper.getCanvas();
      canvas.clear(CK.TRANSPARENT);
      drawCanvas(canvas, area, { x: -column * SIDE, y: -row * SIDE, scale });
      paper.flush();
      tiles.set(name, { scale, area, image: paper.makeImageSnapshot(), lastFrame: frame });
      paper.delete();
    },
    show(target: Canvas, place: Place, cells: Cell[]): void {
      frame += 1;
      const there = cells.flatMap(({ name }) => tiles.get(name) ?? []);
      const missing = cells.filter(({ name }) => !tiles.has(name));
      const farOff = ({ scale }: Tile) => Math.abs(Math.log(scale / place.scale));
      const standIns = missing.length ? [...tiles.values()].filter((tile) =>
        tile.scale <= place.scale * MOST_SHRUNK && tile.scale >= Math.min(place.scale / MOST_STRETCHED, LARGEST_SMALL_PICTURE_SCALE) && missing.some(({ area }) => touch(area, tile.area))) : [];
      for (const tile of [...standIns.sort((a, b) => farOff(b) - farOff(a)), ...there]) {
        tile.lastFrame = frame;
        put(target, tile, place);
      }
    },
    forgetUnder(boxes: DesignBox[]): DesignBox[] {
      const known = [...tiles];
      const shown = boxes.filter((box) => known.some(([, { area }]) => touch(area, box)));
      for (const [name, tile] of known) if (shown.some((box) => touch(tile.area, box))) drop(name, tile);
      return shown;
    },
    keepLastShown(bytes: number): void {
      const spare = tiles.size - Math.floor(bytes / TILE_BYTES);
      if (spare <= 0) return;
      const old = [...tiles].filter(([, { lastFrame }]) => lastFrame < frame).sort(([, a], [, b]) => a.lastFrame - b.lastFrame);
      for (const [name, tile] of old.slice(0, spare)) drop(name, tile);
    },
    forgetAll,
    close(): void {
      forgetAll();
      replacing.delete();
    },
  };
}
