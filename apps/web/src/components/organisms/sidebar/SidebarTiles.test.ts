import { Children, createElement, isValidElement, type KeyboardEvent, type MemoExoticComponent, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setPinnedCircleOrder } from "@/lib/sidebar-preferences";
import { initialState, type Bot } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));

import { botRowProps } from "./Sidebar";
import { SidebarBotTile, SidebarTileGrid } from "./SidebarTiles";

const bot = (extra: Partial<Bot> = {}): Bot => ({
  id: "tako", threadId: "t", name: "Tako", title: "", description: "", notifications: true, color: "chrome",
  unread: false, modelSelection: { instanceId: "fake", model: "m" }, messages: [], ...extra,
});
const dispatch = vi.fn();
const onMenu = vi.fn();
const props = (candidate: Bot, selected = false) => botRowProps({ ...initialState, bots: [candidate], selectedId: selected ? candidate.id : "", activeView: "chat" }, dispatch, candidate, { density: "comfortable", query: "", onMenu });
const tile = (SidebarBotTile as MemoExoticComponent<(props: Parameters<typeof SidebarBotTile>[0]) => ReactNode>).type;

type Props = { children?: ReactNode; [key: string]: unknown };
function find(tree: ReactNode, attribute: string): ReactElement<Props> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<Props>(child)) continue;
    if (child.props[attribute] !== undefined) return child;
    const found = find(child.props.children, attribute);
    if (found) return found;
  }
}

beforeEach(() => {
  dispatch.mockClear();
  onMenu.mockClear();
  vi.stubGlobal("window", { innerWidth: 1280, innerHeight: 800 });
  vi.stubGlobal("HTMLInputElement", class {});
});
afterEach(() => vi.unstubAllGlobals());

describe("the sidebar tiles", () => {
  it("fills the selected tile and marks it current, and shows working, waiting and unread as a dot on the avatar", () => {
    const selected = renderToStaticMarkup(createElement(SidebarBotTile, props(bot(), true)));
    expect(selected).toContain('aria-current="page"');
    expect(selected).toContain("[--tile:var(--color-raised)]");
    expect(renderToStaticMarkup(createElement(SidebarBotTile, props(bot({ busy: true }))))).toContain('data-testid="working-dot"');
    expect(renderToStaticMarkup(createElement(SidebarBotTile, props(bot({ activity: "waiting-on-you" }))))).toContain('data-testid="waiting-dot"');
    const unread = renderToStaticMarkup(createElement(SidebarBotTile, props(bot({ unread: true }))));
    expect(unread).toContain('data-testid="unread-dot"');
    expect(unread).toContain('aria-label="Tako · Unread"');
  });

  it("opens the bot on Enter and its menu from the ContextMenu key", () => {
    let tree: ReactNode;
    function Capture() { tree = tile(props(bot())); return tree; }
    renderToStaticMarkup(createElement(Capture));
    const element = find(tree, "data-sidebar-tile")!;
    const key = (name: string) => (element.props.onKeyDown as (event: KeyboardEvent) => void)({
      key: name, shiftKey: false, preventDefault: vi.fn(), currentTarget: { getBoundingClientRect: () => ({ left: 10, top: 20, width: 94, height: 92 }) },
    } as unknown as KeyboardEvent);
    key("Enter");
    expect(dispatch).toHaveBeenCalledWith({ type: "select", id: "tako" });
    key("ContextMenu");
    expect(onMenu).toHaveBeenCalledWith({ botId: "tako", x: 57, y: 66 });
  });
});

describe("a tile with a dot", () => {
  it("opens the bot's one conversation and shows no dot for an unread line in another of its threads", () => {
    const withWork = bot({ threadId: "main", mainThreadId: "main", unread: true, tasks: [{ threadId: "main", title: "Main", createdAt: 1 }, { threadId: "work", title: "@Scout · work", createdAt: 2, unread: true }] });
    expect(renderToStaticMarkup(createElement(SidebarBotTile, props(withWork)))).not.toContain('data-testid="unread-dot"');
    let tree: ReactNode;
    function Capture() { tree = tile(props(withWork)); return tree; }
    renderToStaticMarkup(createElement(Capture));
    (find(tree, "data-sidebar-tile")!.props.onKeyDown as (event: KeyboardEvent) => void)({ key: "Enter", preventDefault: vi.fn() } as unknown as KeyboardEvent);
    expect(dispatch).toHaveBeenCalledWith({ type: "select", id: "tako" });
  });

  it("still lands on a question waiting on the person in another thread", () => {
    const asking = bot({ threadId: "main", mainThreadId: "main", tasks: [{ threadId: "main", title: "Main", createdAt: 1 }, { threadId: "work", title: "@Scout · work", createdAt: 2, activity: "waiting-on-you" }] });
    let tree: ReactNode;
    function Capture() { tree = tile(props(asking)); return tree; }
    renderToStaticMarkup(createElement(Capture));
    (find(tree, "data-sidebar-tile")!.props.onKeyDown as (event: KeyboardEvent) => void)({ key: "Enter", preventDefault: vi.fn() } as unknown as KeyboardEvent);
    expect(dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "tako", threadId: "work" });
  });
});

describe("the tile grid", () => {
  const pins = (count: number) => Array.from({ length: count }, (_, index) => bot({ id: `pin${index}`, name: `Pin ${index}`, pinned: true }));
  const grid = (pinned: Bot[]) => {
    const row = (candidate: Bot) => botRowProps({ ...initialState, bots: pinned, selectedId: "", activeView: "chat" }, dispatch, candidate, { density: "comfortable", query: "", onMenu });
    return renderToStaticMarkup(createElement(SidebarTileGrid, { primary: null, pinned, row }));
  };
  const tiles = (html: string) => [...html.matchAll(/data-sidebar-bot-row="([^"]+)" data-sidebar-tile="([^"]+)" draggable="(true|false)"/g)]
    .map(([, id, kind, draggable]) => `${kind}:${id}${draggable === "true" ? ":drag" : ""}`);

  afterEach(() => setPinnedCircleOrder([]));

  it.each([1, 2, 3, 5])("draws %i pinned bots, which can be dragged once there are two", (count) => {
    const drag = count > 1 ? ":drag" : "";
    expect(tiles(grid(pins(count)))).toEqual(pins(count).map((pin) => `pinned:${pin.id}${drag}`));
  });

  it("follows the saved pinned order", () => {
    setPinnedCircleOrder(["pin2", "pin0"]);
    expect(tiles(grid(pins(3)))).toEqual(["pinned:pin2:drag", "pinned:pin0:drag", "pinned:pin1:drag"]);
  });

  it("shows nothing when no bot is pinned", () => {
    expect(grid([])).toBe("");
  });

});
