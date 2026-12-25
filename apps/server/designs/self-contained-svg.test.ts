import { expect, it } from "vite-plus/test";

import { selfContainedSvg } from "./self-contained-svg.ts";

it("refuses an SVG that points at anything outside itself", () => {
  const shape = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="10" height="10"/></svg>';
  expect(selfContainedSvg(shape)).toBe(shape);
  expect(selfContainedSvg('<svg><image href="/etc/secret.png"/></svg>')).toBeNull();
  expect(selfContainedSvg('<svg xmlns:x="http://www.w3.org/1999/xlink"><image x:href="&#47;etc/secret.png"/></svg>')).toBeNull();
  expect(selfContainedSvg('<svg><rect style="fill:url(file.svg#a)"/></svg>')).toBeNull();
  expect(selfContainedSvg('<!DOCTYPE svg [<!ENTITY a "b">]><svg/>')).toBeNull();
  const embedded = '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,iVBORw0KGgo="/></svg>';
  expect(selfContainedSvg(embedded)).toBe(embedded);
  expect(selfContainedSvg('<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg></svg>')).toBe("\n<svg></svg>");
  expect(selfContainedSvg('<svg><image href="data:image/svg+xml;base64,PHN2Zz4="/></svg>')).toBeNull();
});
