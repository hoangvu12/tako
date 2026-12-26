export const ELEVATED_CONTROL = "bg-composer inset-ring inset-ring-transparent";
export const ELEVATED_CARD = "bg-composer ring-[0.5px] ring-transparent";
export const ELEVATED_FLOAT = `${ELEVATED_CARD} shadow-(--shadow-float)`;
export const ELEVATED_TINT = "transition-colors duration-[120ms] hover:bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_7%)]";
export const ELEVATED_HOVER = `${ELEVATED_TINT} aria-expanded:bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_7%)]`;
export const ELEVATED_OPEN = "bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_7%)]";
