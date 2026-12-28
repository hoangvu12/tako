const REST_MS = 300;
const START_SLACK = 10;
const EDGE_SLACK = 12;

type Point = { x: number; y: number };
type Box = { left: number; right: number; top: number; bottom: number };

export function towardSubmenu(from: Point, point: Point, submenu: Box): boolean {
  if (submenu.right <= submenu.left || submenu.bottom <= submenu.top) return false;
  const top = submenu.top - EDGE_SLACK;
  const bottom = submenu.bottom + EDGE_SLACK;
  const isAfter = from.x < submenu.left;
  if (!isAfter && from.x <= submenu.right) return point.x >= submenu.left && point.x <= submenu.right && point.y >= top && point.y <= bottom;
  const near = isAfter ? submenu.left : submenu.right;
  const isPastSubmenu = isAfter ? point.x > submenu.right : point.x < submenu.left;
  const progress = Math.min(1, (point.x - from.x) / (near - from.x));
  if (progress <= 0 || isPastSubmenu) return false;
  const highest = from.y - START_SLACK + (top - from.y + START_SLACK) * progress;
  const lowest = from.y + START_SLACK + (bottom - from.y - START_SLACK) * progress;
  return point.y >= highest && point.y <= lowest;
}

const rowUnder = (event: PointerEvent) => (event.target instanceof Element ? event.target.closest<HTMLElement>('[role^="menuitem"]') : null);
const place = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

export function submenuPatience(submenu: () => HTMLElement | null, close: () => void) {
  let start: Point | null = null;
  let resting: { row: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;

  const isOnTheWay = (event: PointerEvent) => {
    const box = submenu()?.getBoundingClientRect();
    return Boolean(start && box && towardSubmenu(start, place(event), box));
  };
  const stop = () => {
    clearTimeout(resting?.timer);
    resting = null;
  };
  const waitOn = (row: HTMLElement, event: PointerEvent) => {
    stop();
    const timer = setTimeout(() => {
      resting = null;
      close();
      row.focus({ preventScroll: true });
    }, event.timeStamp + REST_MS - performance.now());
    resting = { row, timer };
  };

  return {
    stop,
    startsFrom: (point: Point) => { start = point; stop(); },
    arrived: () => { start = null; stop(); },
    moved(event: PointerEvent) {
      if (!resting) return;
      if (resting.row.contains(event.target as Node) && isOnTheWay(event)) waitOn(resting.row, event);
      else stop();
    },
    staysOpenFor(event: Event | undefined): boolean {
      if (!(event instanceof PointerEvent)) return false;
      const row = rowUnder(event);
      if (!row || row.ariaHasPopup || !isOnTheWay(event)) return false;
      waitOn(row, event);
      return true;
    },
  };
}
