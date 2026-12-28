import { createContext, useCallback, useContext, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { whenMayLeave } from "@/lib/leave-guard";
import { BAR_RANK, useChrome, useNativeBar, useSheetPushDepth } from "@/mobile/chrome";
import { useNativeTrail } from "@/mobile/native-push";
import type { MobileChrome } from "@/mobile/platform";
import { PanelSections } from "./RowGroup";
import { type SubPage, SubPageContext, type SubPageNav } from "./sub-page";
import { WipeStack } from "./WipeStack";
import { PaneHeader } from "./PageHead";

export const SheetInSettings = createContext<number | null>(null);

export function SheetPane({ title, footer, children, ...rest }: { title: string; footer?: ReactNode; children: ReactNode; "data-panel-modal"?: string }) {
  const base = useContext(SheetInSettings);
  const outer = useContext(SubPageContext);
  if (base !== null) {
    const nav: SubPageNav = { at: (outer.stack?.length ?? 0) > base ? outer.stack!.at(-1)!.id : undefined, open: outer.open, back: outer.back, stack: outer.stack?.slice(base) };
    return (
      <section {...rest} className="contents">
        <SubPageContext.Provider value={nav}>{children}</SubPageContext.Provider>
        {footer && !nav.at && <div className="flex shrink-0 items-center justify-end gap-2">{footer}</div>}
      </section>
    );
  }
  return <OwnSheetPane title={title} footer={footer} {...rest}>{children}</OwnSheetPane>;
}

function OwnSheetPane({ title, footer, children, ...rest }: { title: string; footer?: ReactNode; children: ReactNode; "data-panel-modal"?: string }) {
  const chrome = useChrome();
  if (chrome?.beginPush && chrome.commitPush && chrome.popPage) {
    return <NativeOwnSheetPane chrome={chrome} title={title} footer={footer} {...rest}>{children}</NativeOwnSheetPane>;
  }
  return <WebOwnSheetPane title={title} footer={footer} {...rest}>{children}</WebOwnSheetPane>;
}

function NativeOwnSheetPane({ chrome, title, footer, children, ...rest }: {
  chrome: MobileChrome;
  title: string;
  footer?: ReactNode;
  children: ReactNode;
  "data-panel-modal"?: string;
}) {
  const pushDepth = useSheetPushDepth();
  const [committed, setCommitted] = useState<SubPage[]>([]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const trail = useNativeTrail<SubPage>(chrome, (_removed, remaining) => whenMayLeave(() => setCommitted(remaining)));

  const open = useCallback((id: string, pageTitle: string) => {
    whenMayLeave(() => trail.push(() => ({ id, title: pageTitle }), (page, pushedTrail) => {
      setCommitted(pushedTrail ?? ((current) => [...current, page]));
      scrollerRef.current?.scrollTo({ top: 0 });
    }));
  }, [trail]);

  const back = useCallback(() => {
    whenMayLeave(() => { if (!trail.back()) setCommitted((current) => current.slice(0, -1)); });
  }, [trail]);

  const top = committed.at(-1);
  const rank = BAR_RANK.sheetPushed + (pushDepth + committed.length) * 0.01;
  useNativeBar(rank, top ? {
    title: top.title,
    leading: [{ id: "back", symbol: "chevron.backward", label: t("mobile.sheet.back") }],
    trailing: [],
  } : null, { back });

  const nav = useMemo<SubPageNav>(() => ({
    at: top?.id,
    open,
    back,
    stack: committed,
  }), [top?.id, open, back, committed]);

  return (
    <section {...rest} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col">
      <PaneHeader title={top?.title ?? title} headingId={titleId} />
      <div ref={scrollerRef} data-wipe-scroll="" className="settings-scroll">
        <div className="settings-pane">
          <SubPageContext.Provider value={nav}>
            <PanelSections>{children}</PanelSections>
          </SubPageContext.Provider>
          {footer && !top && <div className="flex shrink-0 items-center justify-end gap-2">{footer}</div>}
        </div>
      </div>
    </section>
  );
}

function WebOwnSheetPane({ title, footer, children, ...rest }: { title: string; footer?: ReactNode; children: ReactNode; "data-panel-modal"?: string }) {
  const [stack, setStack] = useState<SubPage[]>([]);
  const titleId = useId();
  const at = JSON.stringify(stack);
  const layer = (key: string) => {
    const pages = JSON.parse(key) as SubPage[];
    const top = pages.at(-1);
    const nav: SubPageNav = {
      at: top?.id,
      open: (id, pageTitle) => whenMayLeave(() => setStack([...pages, { id, title: pageTitle }])),
      back: () => whenMayLeave(() => setStack(pages.slice(0, -1))),
    };
    return (
      <>
        <PaneHeader title={top?.title ?? title} headingId={titleId} onBack={top ? nav.back : undefined} />
        <div data-wipe-scroll="" className="settings-scroll">
          <div className="settings-pane">
            <SubPageContext.Provider value={nav}>
              <PanelSections>{children}</PanelSections>
            </SubPageContext.Provider>
            {footer && !top && <div className="flex shrink-0 items-center justify-end gap-2">{footer}</div>}
          </div>
        </div>
      </>
    );
  };
  return (
    <section {...rest} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col">
      <WipeStack at={at} depth={stack.length} group="" layer={layer} />
    </section>
  );
}
