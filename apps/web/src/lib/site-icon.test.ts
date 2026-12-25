import { expect, it } from "vite-plus/test";

import { siteIconUrl } from "./site-icon";

it("asks Google for a public site's icon, and for nothing else", () => {
  const icon = new URL(siteIconUrl(" Example.com. ")!);
  expect(icon.origin + icon.pathname).toBe("https://t1.gstatic.com/faviconV2");
  expect(icon.searchParams.get("url")).toBe("http://example.com");
  for (const name of ["localhost", "127.0.0.1", "https://example.com", "", null]) expect(siteIconUrl(name), String(name)).toBeNull();
});
