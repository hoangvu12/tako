/** Keyboard focus: the neutral 2px focus ring, 1px off a control's edge, drawn inside a row's. The mouse leaves none. */
// the offsets are important: the global :focus-visible rule in styles.css is unlayered and outranks plain utilities
export const GROK_FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1! focus-visible:outline-focus";

/** Keyboard focus on a Simple row or tile: the focus ring drawn inside its edge. */
export const SIMPLE_ROW_FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2! focus-visible:outline-focus";

const SIMPLE_TOP = "flex size-10 shrink-0 items-center justify-center rounded-full border border-ink/[0.08] bg-composer text-ink/[0.92] transition-[background-color,color] duration-[120ms] ease-out";
/** grok lays its hover over the fill as a 6% ink image, at once, with no fade */
export const GROK_HOVER_TINT = "hover:bg-[linear-gradient(rgba(28,28,28,0.035),rgba(28,28,28,0.035))]";
const SIMPLE_TOP_TINT = GROK_HOVER_TINT;
const SIMPLE_TOP_FOCUS = GROK_FOCUS;
export const SIMPLE_TOP_BUTTON = `${SIMPLE_TOP} ${SIMPLE_TOP_TINT} aria-expanded:bg-[linear-gradient(rgba(28,28,28,0.06),rgba(28,28,28,0.06))] ${SIMPLE_TOP_FOCUS}`;
export const SIMPLE_TOP_TOGGLE = `${SIMPLE_TOP} ${SIMPLE_TOP_TINT} ${SIMPLE_TOP_FOCUS}`;

/** The round control at either end of the phone bot list's top row. */
export const PHONE_TOP_BUTTON = "flex size-10 shrink-0 items-center justify-center rounded-full border border-hairline bg-card text-ink hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
