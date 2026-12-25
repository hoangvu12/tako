// the offsets are important: the global :focus-visible rule in styles.css is unlayered and outranks plain utilities
export const GROK_FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1! focus-visible:outline-focus";

export const SIMPLE_ROW_FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2! focus-visible:outline-focus";

const SIMPLE_TOP = "flex size-10 shrink-0 items-center justify-center rounded-full border border-ink/[0.08] bg-composer text-ink/[0.92] transition-[background-color,color] duration-[120ms] ease-out";
export const GROK_HOVER_TINT = "hover:bg-[linear-gradient(rgba(28,28,28,0.035),rgba(28,28,28,0.035))]";
export const SIMPLE_TOP_BUTTON = `${SIMPLE_TOP} ${GROK_HOVER_TINT} aria-expanded:bg-[linear-gradient(rgba(28,28,28,0.06),rgba(28,28,28,0.06))] ${GROK_FOCUS}`;
export const SIMPLE_TOP_TOGGLE = `${SIMPLE_TOP} ${GROK_HOVER_TINT} ${GROK_FOCUS}`;

export const PHONE_TOP_BUTTON = "flex size-10 shrink-0 items-center justify-center rounded-full border border-hairline bg-card text-ink hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
