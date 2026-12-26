let pen: CanvasRenderingContext2D | null | undefined;

export function textWidth(text: string, font = "14px"): number | undefined {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return undefined;
  pen.font = `${font} ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}
