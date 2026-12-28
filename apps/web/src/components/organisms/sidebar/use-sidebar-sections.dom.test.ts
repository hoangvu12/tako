// @vitest-environment happy-dom
import { act } from "react";
import { expect, it, vi } from "vite-plus/test";

import { sidebarBot, sidebarPage } from "@/testing/sidebar-page";

it("counts both clicks of a fast double click on a section's heading", async () => {
  const page = await sidebarPage({ bots: [sidebarBot("atlas", { section: "Work" }), sidebarBot("bea")], sections: ["Work"] });
  const heading = page.heading("Work").querySelector("button")!;
  await act(async () => { heading.click(); heading.click(); });
  expect(heading.getAttribute("aria-expanded")).toBe("true");
  await vi.waitFor(() => expect(page.ids()).toEqual(["atlas", "bea"]));
});
