import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { UI_INPUTS, uiAccessibleLabel, uiButtonLabel, uiButtonLink, uiChildIds, uiChildren, uiHeading, uiString, type UiCardPayload, type UiComponent, type UiScope } from "../../../../../../packages/shared/ui-card";
import { Button, type ButtonLook } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { TabList, TabPanel, Tabs } from "@/components/atoms/Tabs";
import { Dialog } from "@/components/molecules/Dialog";
import { WindowPresence } from "@/components/molecules/Window";
import { ALIGN, CAPTION_SIZE, JUSTIFY, TEXT_SIZE, TITLE_SIZE } from "./card-style";
import { UiCardInput, type UiInputPlace } from "./UiCardInputs";
import { UiAudioPlayer, UiBadge, UiCodeBlock, UiDivider, UiIcon, UiImage, UiMarkdown, UiProgress, UiVideo } from "./UiCardDisplay";
import { UiChart, UiTable } from "./UiCardData";

const TEXT: Record<string, string> = {
  body: `${TEXT_SIZE.md![0]} text-ink`,
  caption: `${CAPTION_SIZE.sm![0]} text-ink-tertiary`,
};

const SUBTITLE = "text-body text-ink-secondary";

const HEADING_SIZE: Record<number, string> = { 1: "xl", 2: "lg", 3: "md", 4: "sm", 5: "sm" };
const headingSize = (level: number) => TITLE_SIZE[HEADING_SIZE[level]!]![0];

const JUSTIFY_KEY: Record<string, string> = {
  start: "start", center: "center", end: "end", spaceBetween: "between", spaceAround: "around", spaceEvenly: "evenly", stretch: "stretch",
};
const justify = (value: unknown) => JUSTIFY[JUSTIFY_KEY[String(value ?? "start")]!];

const BUTTON_LOOKS: Record<string, ButtonLook> = { primary: "primary", default: "secondary", borderless: "quiet" };

interface Tap extends UiInputPlace {
  components: ReadonlyMap<string, UiComponent>;
  card: UiCardPayload;
  pending?: string;
  tap(componentId: string, scope: UiScope): boolean;
  imagesAllowed: boolean;
  allowImages(): void;
}

type Place = { id: string; scope: UiScope; at: Tap };

const weighted = (component: UiComponent): CSSProperties | undefined =>
  typeof component.weight === "number" ? { flex: `${component.weight} 1 0%`, minWidth: 0 } : undefined;

const holdsInputs = (component: UiComponent, at: Tap): boolean => uiChildIds(component).some((id) => {
  const child = at.components.get(id);
  return child !== undefined && (UI_INPUTS.has(child.component) || (child.component === "Row" && holdsInputs(child, at)));
});

export const tapKey = (id: string, scope: UiScope) => `${id}@${scope.path}`;

const headingLevel = (component: UiComponent | undefined, scope: UiScope, at: Tap) =>
  component?.component === "Text" ? uiHeading(uiString(component.text, scope, at.card.dataModel)).level : undefined;

function withSubtitles(places: ReturnType<typeof uiChildren>, at: Tap): ReactNode[] {
  const drawn: ReactNode[] = [];
  for (let index = 0; index < places.length; index += 1) {
    const { id, scope } = places[index]!, next = places[index + 1];
    const node = <UiNode key={`${id}-${scope.path}-${index}`} id={id} scope={scope} at={at} />;
    const below = next && at.components.get(next.id);
    if (next && below?.component === "Text" && headingLevel(at.components.get(id), scope, at) && !headingLevel(below, next.scope, at)) {
      drawn.push(<div key={`${id}-${scope.path}-${index}`} className="min-w-0">{node}<UiNode id={next.id} scope={next.scope} at={at} isSubtitle /></div>);
      index += 1;
    } else drawn.push(node);
  }
  return drawn;
}

export function UiNode({ id, scope, at, opens, isSubtitle }: Place & { opens?: () => void; isSubtitle?: boolean }): ReactNode {
  const component = at.components.get(id);
  if (!component) return null;
  const kids = () => uiChildren(component, scope, at.card.dataModel).map((child, index) => <UiNode key={`${child.id}-${child.scope.path}-${index}`} id={child.id} scope={child.scope} at={at} />);
  const style = weighted(component);
  if (UI_INPUTS.has(component.component)) return <UiCardInput component={component} scope={scope} at={at} style={style} />;
  switch (component.component) {
    case "Text": {
      const heading = uiHeading(uiString(component.text, scope, at.card.dataModel));
      return (
        <div
          data-ui-component={id}
          dir="auto"
          role={heading.level ? "heading" : undefined}
          aria-level={heading.level}
          style={style}
          className={cn("min-w-0 whitespace-pre-wrap break-words", heading.level ? `${headingSize(heading.level)} font-semibold text-ink` : isSubtitle && component.variant === "caption" ? SUBTITLE : TEXT[String(component.variant ?? "body")] ?? TEXT.body)}
        >
          {heading.text}
        </div>
      );
    }
    case "Row":
      return (
        <div data-ui-component={id} style={style} className={cn("flex min-w-0 flex-wrap empty:hidden", holdsInputs(component, at) ? "gap-3" : "gap-2", justify(component.justify), ALIGN[String(component.align ?? "stretch")])}>
          {kids()}
        </div>
      );
    case "Column":
      return (
        <div data-ui-component={id} style={style} className={cn("flex min-w-0 flex-col", holdsInputs(component, at) ? "gap-3" : "gap-2", component.align === undefined && "[&>[data-ui-button]]:self-start", justify(component.justify), ALIGN[String(component.align ?? "stretch")])}>
          {withSubtitles(uiChildren(component, scope, at.card.dataModel), at)}
        </div>
      );
    case "Card":
      return (
        <div data-ui-component={id} style={style} className="flex min-w-0 flex-col rounded-2xl bg-(--card-fill) px-4 py-3.5 text-ink">
          {kids()}
        </div>
      );
    case "Button": {
      const label = uiButtonLabel(at.card, component, scope);
      const busy = at.pending === tapKey(id, scope);
      return (
        <span data-ui-button="" style={style} className="flex max-w-full shrink-0">
          <Button
            data-ui-component={id}
            look={BUTTON_LOOKS[String(component.variant ?? "default")]}
            size="card"
            disabled={at.pending !== undefined || (at.card.done && !opens && !uiButtonLink(at.card, component, scope))}
            busy={busy}
            aria-label={label}
            onClick={(event) => {
              if (!opens) return void at.tap(id, scope);
              event.currentTarget.focus();
              opens();
            }}
            className="min-w-0 grow"
          >
            <bdi>{label}</bdi>
          </Button>
        </span>
      );
    }
    case "List": {
      const across = component.direction === "horizontal";
      return (
        <div data-ui-component={id} role="list" style={style} className={cn("flex min-w-0", across ? "gap-2 overflow-x-auto" : "-mx-2 -my-1.5 flex-col", ALIGN[String(component.align ?? "stretch")])}>
          {uiChildren(component, scope, at.card.dataModel).map((child, index) => (
            <div key={`${child.id}-${child.scope.path}-${index}`} role="listitem" className={cn("flex min-h-[60px] w-full min-w-0 flex-col justify-center rounded-2xl px-2 py-2.5 text-start", across && "w-auto shrink-0")}>
              <UiNode id={child.id} scope={child.scope} at={at} />
            </div>
          ))}
        </div>
      );
    }
    case "Tabs":
      return <UiTabs id={id} scope={scope} at={at} />;
    case "Modal":
      return <UiModal id={id} scope={scope} at={at} />;
    case "Carousel":
      return <UiCarousel id={id} scope={scope} at={at} />;
    case "Image":
      return <UiImage component={component} style={style} allowed={at.imagesAllowed} allow={at.allowImages} />;
    case "Icon":
      return <UiIcon component={component} style={style} />;
    case "Video":
      return <UiVideo component={component} style={style} imagesAllowed={at.imagesAllowed} />;
    case "AudioPlayer":
      return <UiAudioPlayer component={component} style={style} />;
    case "Divider":
      return <UiDivider component={component} style={style} />;
    case "Badge":
      return <UiBadge component={component} style={style} />;
    case "Progress":
      return <UiProgress component={component} style={style} />;
    case "Markdown":
      return <UiMarkdown component={component} style={style} />;
    case "CodeBlock":
      return <UiCodeBlock component={component} style={style} />;
    case "Table":
      return <UiTable component={component} scope={scope} data={at.card.dataModel} name={uiAccessibleLabel(component)} style={style} />;
    case "Chart":
      return <UiChart component={component} scope={scope} data={at.card.dataModel} style={style} />;
    default:
      return null;
  }
}

function UiTabs({ id, scope, at }: Place) {
  const component = at.components.get(id)!;
  const tabs = Array.isArray(component.tabs) ? component.tabs.flatMap((tab) => (tab && typeof tab === "object" && !Array.isArray(tab) && typeof tab.child === "string" ? [{ child: tab.child, title: uiString(tab.title, scope, at.card.dataModel) }] : [])) : [];
  const [chosen, setChosen] = useState("0");
  return (
    <div data-ui-component={id} style={weighted(component)} className="min-w-0">
      <Tabs value={chosen} onValueChange={setChosen} className="flex min-w-0 flex-col gap-3">
        <div className="overflow-x-auto [scrollbar-width:none]">
          <TabList
            tabs={tabs.map((tab, index) => ({ value: String(index), label: <bdi>{tab.title}</bdi> }))}
            label={uiAccessibleLabel(component) ?? tabs.map((tab) => tab.title).join(", ")}
            className="w-max"
          />
        </div>
        {tabs.map((tab, index) => (
          <TabPanel key={`${tab.child}-${index}`} value={String(index)} className="min-w-0 rounded-field">
            <UiNode id={tab.child} scope={scope} at={at} />
          </TabPanel>
        ))}
      </Tabs>
    </div>
  );
}

function UiModal({ id, scope, at }: Place) {
  const component = at.components.get(id)!;
  const trigger = String(component.trigger);
  const [open, setOpen] = useState(false);
  const button = at.components.get(trigger);
  const inside: Tap = {
    ...at,
    tap: (componentId, where) => {
      const went = at.tap(componentId, where);
      if (went) setOpen(false);
      return went;
    },
  };
  return (
    <>
      <UiNode id={trigger} scope={scope} at={at} opens={() => setOpen(true)} />
      <WindowPresence>{open && (
        <Dialog key="modal" title={button ? uiButtonLabel(at.card, button, scope) : ""} onClose={() => setOpen(false)}>
          <div data-ui-component={id} className="flex min-w-0 flex-col px-2.5 pb-2 text-body">
            <UiNode id={String(component.content)} scope={scope} at={inside} />
          </div>
        </Dialog>
      )}</WindowPresence>
    </>
  );
}

function UiCarousel({ id, scope, at }: Place) {
  const component = at.components.get(id)!;
  const slides = uiChildren(component, scope, at.card.dataModel);
  const [shown, setShown] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const current = Math.min(shown, Math.max(0, slides.length - 1));
  const go = (index: number) => {
    const next = Math.max(0, Math.min(slides.length - 1, index));
    setShown(next);
    const slide = track.current?.children[next];
    if (slide instanceof HTMLElement) track.current!.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
  };
  const follow = () => {
    const box = track.current;
    if (!box) return;
    const offsets = [...box.children].map((slide) => Math.abs((slide as HTMLElement).offsetLeft - box.scrollLeft));
    setShown(offsets.indexOf(Math.min(...offsets)));
  };
  const keys = (event: KeyboardEvent<HTMLElement>) => {
    const from = event.target as Element;
    if (event.defaultPrevented || from.getAttribute("role") === "tab" || from.closest("input, textarea, select, [contenteditable]")) return;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    go(current + step);
  };
  return (
    <div data-ui-component={id} role="region" aria-roledescription={t("uiCard.carousel.role")} aria-label={uiAccessibleLabel(component)} style={weighted(component)} onKeyDown={keys} className="flex min-w-0 flex-col gap-2.5">
      <div ref={track} data-carousel-track="" tabIndex={0} onScroll={follow} className="relative flex snap-x snap-mandatory gap-3 overflow-x-auto rounded-2xl outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-focus [&::-webkit-scrollbar]:hidden">
        {slides.map((slide, index) => (
          <div key={`${slide.id}-${slide.scope.path}-${index}`} role="group" aria-roledescription={t("uiCard.carousel.slideRole")} aria-label={t("uiCard.carousel.slide", { index: index + 1, count: slides.length })} className="flex min-w-0 shrink-0 basis-4/5 snap-start flex-col">
            <UiNode id={slide.id} scope={slide.scope} at={at} />
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="flex items-center justify-between">
          <IconButton label={t("uiCard.carousel.previous")} disabled={current === 0} onClick={() => go(current - 1)}><ChevronLeft size={16} className="rtl:rotate-180" /></IconButton>
          <div className="flex">
            {slides.map((slide, index) => (
              <IconButton key={`${slide.id}-${slide.scope.path}-${index}`} label={t("uiCard.carousel.show", { index: index + 1 })} aria-current={index === current || undefined} size="tight" onClick={() => go(index)}>
                <span className={cn("size-1.5 rounded-full", index === current ? "bg-ink" : "bg-ink/20")} />
              </IconButton>
            ))}
          </div>
          <IconButton label={t("uiCard.carousel.next")} disabled={current === slides.length - 1} onClick={() => go(current + 1)}><ChevronRight size={16} className="rtl:rotate-180" /></IconButton>
        </div>
      )}
    </div>
  );
}
