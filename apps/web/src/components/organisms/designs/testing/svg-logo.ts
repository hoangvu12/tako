import { designOf } from "../../../../../../../packages/shared/design-drawing/testing/samples";

export const SVG_LOGO = "img_00000000000000e5_24x24.png";
export const SVG_LOGO_MARKUP = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M12 1 22 7v10l-10 6L2 17V7z" fill="#e4572e" fill-opacity="0.6"/><circle cx="12" cy="12" r="5" fill="#29335c"/><path d="M4 6c5 4 11-4 16 1" stroke="#1c1b19" stroke-width="0.6" fill="none"/></svg>`;

export const largeLogoDesign = designOf({ width: 1440, height: 900, background: "#f7f5f0", children: [{ src: SVG_LOGO, width: 1200, height: 800 }] });

export const svgLogoDesign = designOf({ width: 100, height: 60, padding: 10, gap: 10, background: "#f7f5f0", children: [
  { src: SVG_LOGO, width: 24 }, { width: 40, height: 40, backgroundImage: `url("${SVG_LOGO}")`, backgroundSize: "12px 12px" },
] });
