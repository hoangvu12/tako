const ORANGE = "var(--art-orange)";
const CREAM = "var(--art-cream)";

export const OBJECTS = {
  parcel: {
    box: [24, 48, 152, 88],
    drawing: (
      <>
        <g fill={ORANGE}>
          <path d="M 44 70 l -16 -18 h 40 l 12 18 Z" />
          <path d="M 156 70 l 16 -18 h -40 l -12 18 Z" />
          <rect x="44" y="70" width="112" height="62" rx="7" />
        </g>
        <rect x="92" y="70" width="16" height="62" fill={CREAM} />
      </>
    ),
  },
} as const;
