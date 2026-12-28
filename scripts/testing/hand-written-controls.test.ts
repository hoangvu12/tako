import { describe, expect, it } from "vite-plus/test";

import { grown, handWritten, handWrittenInTheApp, listedControls } from "./hand-written-controls.ts";

describe("controls come from the atoms", () => {
  it("no page file gains a hand-written control, popup, tab or switch", () => {
    expect(
      grown(handWrittenInTheApp(), listedControls()),
      "Use the part from apps/web/src/components/atoms (docs/design-system.md names them). A file you moved, or made shorter: node --experimental-strip-types scripts/testing/hand-written-controls.ts",
    ).toEqual([]);
  });

  it("counts plain, animated and created elements and the roles of popups, and no comment", () => {
    expect(handWritten(`<button type="button" /> <motion.button /> createElement("input") <div role="menu" />`)).toEqual({ control: 3, popup: 1 });
    expect(handWritten(`/* <button> */\n// <input>\n<Button /> <ButtonRow /> <a href="https://example.com/<select">x</a>`)).toEqual({ control: 1 });
  });

  it("leaves out what looks for a control, and a file picker only where it is hidden", () => {
    expect(handWritten(`target.closest('[role="menu"], button[role="tab"]')`)).toEqual({});
    expect(handWritten(`<input ref={picker} type="file" hidden /> <input\n type="file"\n className="hidden"\n/> <div role="tab" />`)).toEqual({ popup: 1 }); // test-pattern-allowed: the sample the rule is tried on
    expect(handWritten(`<input type="file" aria-label="Photo" /> <input type="file" /> <input type="time" hidden />`)).toEqual({ control: 3 });
  });

  it("names a file that grew and leaves one that shrank alone", () => {
    expect(grown({ "a.tsx": { control: 3 }, "b.tsx": { control: 1 } }, { "a.tsx": { control: 2 }, "b.tsx": { control: 4 } })).toEqual(["a.tsx: 3 × hand-written control, 2 allowed"]);
  });
});
