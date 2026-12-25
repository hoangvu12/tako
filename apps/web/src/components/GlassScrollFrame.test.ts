import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { publishGlassInsets, watchScrollFade } from "./GlassScrollFrame";

function child(glassBar: string | undefined, height: number) {
  return { dataset: glassBar === undefined ? {} : { glassBar }, getBoundingClientRect: () => ({ height }) };
}

function frame(children: ReturnType<typeof child>[]) {
  const vars = new Map<string, string>();
  const element = { children, style: { setProperty: (name: string, value: string) => vars.set(name, value) } };
  publishGlassInsets(element as unknown as HTMLElement);
  return vars;
}

describe("publishGlassInsets", () => {
  it("publishes each bar's height, rounded up so no row ever tucks under a sub-pixel edge", () => {
    const vars = frame([child("top", 120.4), child(undefined, 900), child("bottom", 186)]);
    expect(vars.get("--glass-top")).toBe("121px");
    expect(vars.get("--glass-bottom")).toBe("186px");
  });

  it("publishes 0px for an edge without a bar, so a header-only frame keeps no bottom gap", () => {
    const vars = frame([child("top", 64), child(undefined, 500)]);
    expect(vars.get("--glass-top")).toBe("64px");
    expect(vars.get("--glass-bottom")).toBe("0px");
  });

  it("ignores everything that is not a bar, the scroller included", () => {
    const vars = frame([child(undefined, 700), child("sideways", 40)]);
    expect(vars.get("--glass-top")).toBe("0px");
    expect(vars.get("--glass-bottom")).toBe("0px");
  });
});

describe("the scroll fade", () => {
  const resized: (() => void)[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    resized.length = 0;
  });

  function list(scrollHeight: number, clientHeight = 500) {
    const listeners = new Map<string, () => void>();
    const element = {
      scrollTop: 0, scrollHeight, clientHeight, children: [{}],
      addEventListener: (type: string, listener: () => void) => { listeners.set(type, listener); },
      removeEventListener: (type: string) => { listeners.delete(type); },
      scrollTo: (top: number) => { element.scrollTop = top; listeners.get("scroll")?.(); },
    };
    return element;
  }
  function frame() {
    const attributes = new Map<string, string>();
    return {
      fade: () => attributes.get("data-scroll-fade") ?? null,
      setAttribute: (name: string, value: string) => { attributes.set(name, value); },
      removeAttribute: (name: string) => { attributes.delete(name); },
    };
  }
  const watch = (scroller: ReturnType<typeof list>, target: ReturnType<typeof frame>) => watchScrollFade(scroller as unknown as HTMLElement, target as unknown as HTMLElement);
  it("fades only the bottom at the top of a long list, both edges in the middle, and only the top at its end", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const rows = list(2000);
    const target = frame();
    const stop = watch(rows, target);
    expect(target.fade()).toBe("end");
    rows.scrollTo(700);
    expect(target.fade()).toBe("both");
    rows.scrollTo(1500);
    expect(target.fade()).toBe("start");
    rows.scrollTo(1499.5);
    expect(target.fade()).toBe("start");
    rows.scrollTo(0);
    expect(target.fade()).toBe("end");
    stop();
    expect(target.fade()).toBeNull();
  });

  it("shows no fade on a list that fits, and drops both when a scrolled list shrinks to fit", () => {
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized.push(callback); }
      observe() {}
      disconnect() {}
    });
    const short = frame();
    watch(list(480), short);
    expect(short.fade()).toBeNull();
    const rows = list(2000);
    const target = frame();
    watch(rows, target);
    rows.scrollTo(700);
    expect(target.fade()).toBe("both");
    rows.scrollHeight = 500;
    rows.scrollTop = 0;
    for (const callback of resized) callback();
    expect(target.fade()).toBeNull();
  });
});
