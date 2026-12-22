export const GLIDE_MS = 340;
const SPRING_RESPONSE_MS = 300;
const SPRING_RATE = (2 * Math.PI) / SPRING_RESPONSE_MS;
const criticallyDamped = (ms: number) => 1 - (1 + ms * SPRING_RATE) * Math.exp(-ms * SPRING_RATE);
export const GLIDE_TOP_SPEED_PER_MS = SPRING_RATE / Math.E;
const CURVE_STEPS = 34;
export const GLIDE_EASING = `linear(${Array.from({ length: CURVE_STEPS + 1 }, (_, step) => (step === CURVE_STEPS ? 1 : +criticallyDamped((step / CURVE_STEPS) * GLIDE_MS).toFixed(4))).join(", ")})`;
export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
export const LEFTOVER_FADE_MS = 140;

export class Glide {
  readonly #animations: Animation[] = [];
  readonly #restores: (() => void)[] = [];

  play(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions = {}): Animation {
    const animation = el.animate(frames, { duration: GLIDE_MS, easing: GLIDE_EASING, ...options });
    this.#animations.push(animation);
    return animation;
  }

  onEnd(restore: () => void): void {
    this.#restores.push(restore);
  }

  layer(parent: Element, layer: HTMLElement): void {
    parent.append(layer);
    this.onEnd(() => layer.remove());
  }

  end(): void {
    for (const animation of this.#animations) animation.cancel();
    for (const restore of this.#restores) restore();
  }

  async rested(): Promise<void> {
    await Promise.all(this.#animations.map((animation) => animation.finished));
  }
}

export interface GlidePart {
  beforeCommit?(glide: Glide): void;
  afterCommit(glide: Glide): void;
}

export function opacityOf(el: Element): number {
  return parseFloat(getComputedStyle(el).opacity);
}

export function morphLayer(style: Partial<CSSStyleDeclaration>): HTMLDivElement {
  const node = document.createElement("div");
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("data-morph-layer", "");
  node.inert = true;
  Object.assign(node.style, { position: "absolute", top: "0", pointerEvents: "none" }, style);
  return node;
}

/** A copy that still shows the mascots: a cloned canvas comes out blank, so each is painted again from its original. */
export function copyOf<T extends HTMLElement>(node: T): T {
  const copy = node.cloneNode(true) as T;
  const painted = node.querySelectorAll("canvas");
  copy.querySelectorAll("canvas").forEach((canvas, index) => {
    const source = painted[index];
    if (source?.width && source.height) canvas.getContext("2d")?.drawImage(source, 0, 0);
  });
  return copy;
}
