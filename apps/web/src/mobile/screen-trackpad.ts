export const TAP_SLOP = 8;
export const HOLD_MS = 420;
export const DOUBLE_TAP_MS = 320;
export const TWO_TAP_MS = 300;
export const SCROLL_SLOP = 10;
export const PINCH_RATIO = 0.08;
export const WHEEL_STEP = 18;
export const MAX_ZOOM = 4;

export type FrameSize = { w: number; h: number };
export type FrameRect = { left: number; top: number; width: number; height: number };
export type Point2D = { x: number; y: number };

export type Button = "left" | "right";

export type TrackpadAction =
  | { kind: "move"; dx: number; dy: number; dt: number }
  | { kind: "press"; button: Button; down: boolean; hold?: boolean }
  | { kind: "click"; button: Button; count: 1 | 2 }
  | { kind: "scroll"; dx: number; dy: number }
  | { kind: "zoom"; factor: number; cx: number; cy: number; dx: number; dy: number };

type Mode = "idle" | "one" | "move" | "hold" | "two" | "scroll" | "pinch" | "done";
interface Touch { x: number; y: number; startX: number; startY: number; at: number }

const distance = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

export class TrackpadGestures {
  private touches = new Map<number, Touch>();
  private mode: Mode = "idle";
  private startAt = 0;
  private lastMoveAt = 0;
  private twoAt = 0;
  private twoMoved = false;
  private center = { x: 0, y: 0 };
  private spread = 0;
  private startSpread = 0;
  private startCenter = { x: 0, y: 0 };
  private lastTap: { at: number; count: 1 | 2 } | null = null;
  private holdId: number | undefined;

  get state(): Mode { return this.mode; }

  holdDueAt(): number | null {
    return this.mode === "one" ? this.startAt + HOLD_MS : null;
  }

  hasTouch(id: number): boolean {
    return this.touches.has(id);
  }

  down(id: number, x: number, y: number, at: number): TrackpadAction[] {
    this.touches.set(id, { x, y, startX: x, startY: y, at });
    const count = this.touches.size;
    if (count === 1) {
      this.mode = "one";
      this.startAt = at;
      this.lastMoveAt = at;
      return [];
    }
    if (count === 2 && (this.mode === "one" || this.mode === "move")) {
      this.mode = "two";
      this.twoAt = at;
      this.twoMoved = false;
      this.lastTap = null;
      const [a, b] = [...this.touches.values()];
      this.center = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      this.startCenter = { ...this.center };
      this.spread = this.startSpread = Math.max(1, distance(a!.x, a!.y, b!.x, b!.y));
      return [];
    }
    if (this.mode !== "hold") this.mode = "done";
    return [];
  }

  move(id: number, x: number, y: number, at: number): TrackpadAction[] {
    const touch = this.touches.get(id);
    if (!touch) return [];
    const px = touch.x;
    const py = touch.y;
    touch.x = x;
    touch.y = y;
    const dt = Math.max(1, at - this.lastMoveAt);
    switch (this.mode) {
      case "one": {
        if (distance(x, y, touch.startX, touch.startY) <= TAP_SLOP) return [];
        this.mode = "move";
        this.lastTap = null;
        this.lastMoveAt = at;
        return [{ kind: "move", dx: x - touch.startX, dy: y - touch.startY, dt }];
      }
      case "move":
      case "hold":
        if (this.mode === "hold" && id !== this.holdId) return [];
        this.lastMoveAt = at;
        return x === px && y === py ? [] : [{ kind: "move", dx: x - px, dy: y - py, dt }];
      case "two":
      case "scroll":
      case "pinch":
        return this.twoFingers();
      default:
        return [];
    }
  }

  up(id: number, at: number): TrackpadAction[] {
    if (!this.touches.has(id)) return [];
    this.touches.delete(id);
    const left = this.touches.size;
    const actions: TrackpadAction[] = [];
    switch (this.mode) {
      case "one": {
        const count: 1 | 2 = this.lastTap && this.lastTap.count === 1 && at - this.lastTap.at <= DOUBLE_TAP_MS ? 2 : 1;
        this.lastTap = { at, count };
        actions.push({ kind: "click", button: "left", count });
        break;
      }
      case "hold":
        if (id === this.holdId || left === 0) {
          actions.push({ kind: "press", button: "left", down: false });
          this.mode = left ? "done" : "idle";
        }
        break;
      case "two":
        if (left === 0 && !this.twoMoved && at - this.twoAt <= TWO_TAP_MS) actions.push({ kind: "click", button: "right", count: 1 });
        else if (left === 1) this.twoMoved ||= at - this.twoAt > TWO_TAP_MS;
        break;
      case "scroll":
      case "pinch":
        this.mode = "done";
        break;
    }
    if (left === 0) this.mode = "idle";
    return actions;
  }

  hold(at: number): TrackpadAction[] {
    if (this.mode !== "one" || at < this.startAt + HOLD_MS) return [];
    this.mode = "hold";
    this.holdId = this.firstId();
    this.lastTap = null;
    return [{ kind: "press", button: "left", down: true, hold: true }];
  }

  /** the system took the touches (a notification, the app switcher): a held button lets go */
  cancel(): TrackpadAction[] {
    const held = this.mode === "hold";
    this.touches.clear();
    this.mode = "idle";
    this.lastTap = null;
    return held ? [{ kind: "press", button: "left", down: false }] : [];
  }

  private firstId(): number | undefined {
    return this.touches.keys().next().value;
  }

  private twoFingers(): TrackpadAction[] {
    if (this.touches.size !== 2) return [];
    const [a, b] = [...this.touches.values()];
    const center = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    const spread = Math.max(1, distance(a!.x, a!.y, b!.x, b!.y));
    const previous = this.center;
    const previousSpread = this.spread;
    this.center = center;
    this.spread = spread;
    if (this.mode === "two") {
      if (Math.abs(spread / this.startSpread - 1) > PINCH_RATIO) {
        this.mode = "pinch";
        this.twoMoved = true;
        return [{ kind: "zoom", factor: spread / this.startSpread, cx: center.x, cy: center.y, dx: center.x - this.startCenter.x, dy: center.y - this.startCenter.y }];
      }
      if (distance(center.x, center.y, this.startCenter.x, this.startCenter.y) > SCROLL_SLOP) {
        this.mode = "scroll";
        this.twoMoved = true;
        return [{ kind: "scroll", dx: center.x - this.startCenter.x, dy: center.y - this.startCenter.y }];
      }
      return [];
    }
    if (this.mode === "scroll") {
      const dx = center.x - previous.x;
      const dy = center.y - previous.y;
      return dx || dy ? [{ kind: "scroll", dx, dy }] : [];
    }
    return [{ kind: "zoom", factor: spread / previousSpread, cx: center.x, cy: center.y, dx: center.x - previous.x, dy: center.y - previous.y }];
  }
}

export function trackpadGain(speed: number): number {
  return 1 + Math.min(1, Math.max(0, (speed - 0.25) / 1.1)) * 1.4;
}

export function wheelSteps(rest: number, fingerDelta: number, step = WHEEL_STEP): { steps: number; rest: number } {
  const total = rest - fingerDelta;
  const steps = Math.trunc(total / step);
  return { steps, rest: total - steps * step };
}

export interface ScreenView { scale: number; x: number; y: number }
export const FIT_VIEW: ScreenView = { scale: 1, x: 0, y: 0 };

export function clampView(view: ScreenView, width: number, height: number): ScreenView {
  const scale = Math.min(MAX_ZOOM, Math.max(1, view.scale));
  const x = Math.min(0, Math.max(width - width * scale, view.x));
  const y = Math.min(0, Math.max(height - height * scale, view.y));
  return { scale, x, y };
}

export function zoomView(view: ScreenView, action: { factor: number; cx: number; cy: number; dx: number; dy: number }, width: number, height: number): ScreenView {
  const scale = Math.min(MAX_ZOOM, Math.max(1, view.scale * action.factor));
  const ratio = scale / view.scale;
  const fromX = action.cx - action.dx;
  const fromY = action.cy - action.dy;
  return clampView({ scale, x: action.cx - (fromX - view.x) * ratio, y: action.cy - (fromY - view.y) * ratio }, width, height);
}

export function followCursor(view: ScreenView, cursorX: number, cursorY: number, width: number, height: number, margin = 36): ScreenView {
  if (view.scale <= 1) return view;
  const onX = view.x + cursorX * view.scale;
  const onY = view.y + cursorY * view.scale;
  const x = onX < margin ? margin - cursorX * view.scale : onX > width - margin ? width - margin - cursorX * view.scale : view.x;
  const y = onY < margin ? margin - cursorY * view.scale : onY > height - margin ? height - margin - cursorY * view.scale : view.y;
  return x === view.x && y === view.y ? view : clampView({ ...view, x, y }, width, height);
}

export function resizeView(view: ScreenView, from: { width: number; height: number }, to: { width: number; height: number }): ScreenView {
  if (!from.width || !from.height) return clampView(view, to.width, to.height);
  return clampView({ scale: view.scale, x: view.x * (to.width / from.width), y: view.y * (to.height / from.height) }, to.width, to.height);
}

export function moveCursor(cursor: { x: number; y: number }, action: { dx: number; dy: number; dt: number }, desktop: { width: number; height: number }, pxPerFrame: number, scale: number): { x: number; y: number } {
  const gain = trackpadGain(Math.hypot(action.dx, action.dy) / action.dt);
  const k = (gain * pxPerFrame) / scale;
  return {
    x: Math.min(desktop.width - 1, Math.max(0, cursor.x + action.dx * k)),
    y: Math.min(desktop.height - 1, Math.max(0, cursor.y + action.dy * k)),
  };
}

/** RFB button bits: left 1, right 4, wheel up 8, wheel down 16, wheel left 32, wheel right 64. */
export const BUTTON_MASK: Record<Button, number> = { left: 1, right: 4 };
export const WHEEL_MASK = { up: 1 << 3, down: 1 << 4, left: 1 << 5, right: 1 << 6 } as const;

export function pointerEvents(action: Extract<TrackpadAction, { kind: "press" | "click" }>, x: number, y: number, held: number): Array<[number, number, number]> {
  const bit = BUTTON_MASK[action.button];
  if (action.kind === "press") return [[x, y, action.down ? held | bit : held & ~bit]];
  return [[x, y, held | bit], [x, y, held & ~bit]];
}

/** One wheel notch per step, each a press and release of the wheel button, as noVNC sends a mouse wheel. */
export function wheelEvents(steps: number, horizontal: boolean, x: number, y: number, held: number): Array<[number, number, number]> {
  const bit = horizontal ? (steps > 0 ? WHEEL_MASK.right : WHEEL_MASK.left) : (steps > 0 ? WHEEL_MASK.down : WHEEL_MASK.up);
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < Math.min(12, Math.abs(steps)); i += 1) out.push([x, y, held | bit], [x, y, held]);
  return out;
}

export function containRect(el: FrameRect, content: FrameSize): FrameRect {
  if (el.width <= 0 || el.height <= 0 || content.w <= 0 || content.h <= 0) {
    return { left: el.left, top: el.top, width: 0, height: 0 };
  }
  const scale = Math.min(el.width / content.w, el.height / content.h);
  const width = content.w * scale;
  const height = content.h * scale;
  return {
    left: el.left + (el.width - width) / 2,
    top: el.top + (el.height - height) / 2,
    width,
    height,
  };
}

export function clampRemotePoint(p: Point2D, remote: FrameSize): Point2D {
  if (remote.w <= 0 || remote.h <= 0) return { x: 0, y: 0 };
  return {
    x: Math.min(remote.w - 1, Math.max(0, p.x)),
    y: Math.min(remote.h - 1, Math.max(0, p.y)),
  };
}

export function clientToRemote(p: Point2D, box: FrameRect, remote: FrameSize): Point2D {
  if (box.width <= 0 || box.height <= 0 || remote.w <= 0 || remote.h <= 0) return { x: 0, y: 0 };
  return clampRemotePoint({
    x: ((p.x - box.left) * remote.w) / box.width,
    y: ((p.y - box.top) * remote.h) / box.height,
  }, remote);
}

export function remoteToClient(p: Point2D, box: FrameRect, remote: FrameSize): Point2D {
  if (box.width <= 0 || box.height <= 0 || remote.w <= 0 || remote.h <= 0) return { x: box.left, y: box.top };
  return {
    x: box.left + (p.x * box.width) / remote.w,
    y: box.top + (p.y * box.height) / remote.h,
  };
}

/** Outbound pointer event with monotonic sequence number for ordered transport delivery. */
export interface SequencedPointerMessage {
  seq: number;
  kind: "move" | "button" | "scroll";
  x: number;
  y: number;
  mask: number;
}

export class PointerDispatchQueue {
  private seq = 0;
  private pendingMove: { x: number; y: number; mask: number } | null = null;
  private sentMove: { x: number; y: number; mask: number } | null = null;

  constructor(private readonly emit: (msg: SequencedPointerMessage) => void) {}

  queueMove(x: number, y: number, mask: number, remote?: FrameSize | null): void {
    const pt = remote ? clampRemotePoint({ x, y }, remote) : { x, y };
    this.pendingMove = { x: pt.x, y: pt.y, mask };
  }

  flushMove(): SequencedPointerMessage | null {
    const next = this.pendingMove;
    if (!next) return null;
    this.pendingMove = null;
    if (this.sentMove && this.sentMove.x === next.x && this.sentMove.y === next.y && this.sentMove.mask === next.mask) {
      return null;
    }
    this.sentMove = next;
    const msg: SequencedPointerMessage = { seq: ++this.seq, kind: "move", ...next };
    this.emit(msg);
    return msg;
  }

  sendButton(x: number, y: number, mask: number, remote?: FrameSize | null): SequencedPointerMessage {
    this.flushMove();
    const pt = remote ? clampRemotePoint({ x, y }, remote) : { x, y };
    this.sentMove = { x: pt.x, y: pt.y, mask };
    const msg: SequencedPointerMessage = { seq: ++this.seq, kind: "button", x: pt.x, y: pt.y, mask };
    this.emit(msg);
    return msg;
  }

  sendScroll(x: number, y: number, mask: number, remote?: FrameSize | null): SequencedPointerMessage {
    this.flushMove();
    const pt = remote ? clampRemotePoint({ x, y }, remote) : { x, y };
    const msg: SequencedPointerMessage = { seq: ++this.seq, kind: "scroll", x: pt.x, y: pt.y, mask };
    this.emit(msg);
    return msg;
  }

  hasSent(x: number, y: number, mask: number): boolean {
    return this.sentMove !== null && this.sentMove.x === x && this.sentMove.y === y && this.sentMove.mask === mask;
  }

  reset(): void {
    this.pendingMove = null;
    this.sentMove = null;
  }
}

/** X keysyms for the keys a phone keyboard (or one paired to it) sends that are not text. */
export const SPECIAL_KEYS: Record<string, { keysym: number; code: string; keyCode: number }> = {
  Backspace: { keysym: 0xff08, code: "Backspace", keyCode: 8 },
  Enter: { keysym: 0xff0d, code: "Enter", keyCode: 13 },
  Tab: { keysym: 0xff09, code: "Tab", keyCode: 9 },
  Escape: { keysym: 0xff1b, code: "Escape", keyCode: 27 },
  Delete: { keysym: 0xffff, code: "Delete", keyCode: 46 },
  ArrowLeft: { keysym: 0xff51, code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { keysym: 0xff52, code: "ArrowUp", keyCode: 38 },
  ArrowRight: { keysym: 0xff53, code: "ArrowRight", keyCode: 39 },
  ArrowDown: { keysym: 0xff54, code: "ArrowDown", keyCode: 40 },
  Home: { keysym: 0xff50, code: "Home", keyCode: 36 },
  End: { keysym: 0xff57, code: "End", keyCode: 35 },
};
