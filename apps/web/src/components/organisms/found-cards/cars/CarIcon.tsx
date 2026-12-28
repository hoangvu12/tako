import { glyph } from "@/icons/glyph";

export const CarIcon = glyph("car", (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={16} height={16} viewBox="0 0 16 16" fill="none" {...props}>
    <g stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.75 8.25 4 4.9a1.75 1.75 0 0 1 1.64-1.15h4.72A1.75 1.75 0 0 1 12 4.9l1.25 3.35v3.5a.5.5 0 0 1-.5.5h-9.5a.5.5 0 0 1-.5-.5Z" />
      <path d="M2.75 8.25h10.5M5.25 10.25h.5M10.25 10.25h.5M4.25 12.25v1M11.75 12.25v1" />
    </g>
  </svg>
));
