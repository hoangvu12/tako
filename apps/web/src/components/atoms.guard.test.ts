import { sep } from "node:path";
import { expect, it } from "vite-plus/test";
import { classesGiven, jsxTags, pageFiles } from "@/testing/jsx-tags";

const FINISHED = ["Badge", "Button", "ButtonLink", "Checkbox", "IconButton", "IconLink", "Kbd", "MenuArrow", "Meter", "PasswordField", "Progress", "Radio", "SegmentedControl", "Slider", "Spinner", "StatusDot", "Switch", "TextArea", "TextButton", "TextField", "TextLink"];
const PLACES = /^(?:@?[a-z-]+(?:\[[^\]]+\])?:)*-?(?:m[trblxyse]?|w|min-w|max-w|flex|grow|shrink|basis|self|justify-self|order|col|row|top|bottom|start|end|left|right|inset|inset-x|inset-y|z)-\S+$|^(?:@?[a-z-]+(?:\[[^\]]+\])?:)*(?:absolute|relative|sticky|grow|shrink|hidden|block|flex|inline-flex)$/;

function restyled(file: string, source: string): string[] {
  const used = FINISHED.filter((name) => new RegExp(`\\b${name}\\b[^;]*from "[^"]*/atoms/`).test(source));
  return jsxTags(file, source, used).flatMap(({ at, name, text }) =>
    classesGiven(text).filter((given) => !PLACES.test(given)).map((given) => `${at}: ${name} takes no ${given}`));
}

it("a finished atom is placed by the screen that uses it, never restyled", () => {
  const found = pageFiles().filter(({ file }) => !file.includes(`${sep}atoms${sep}`)).flatMap(({ file, source }) => restyled(file, source));
  expect(found, "Pick its look or size instead (docs/design-system.md). A look it lacks is added to the atom.").toEqual([]);
});

it("tells a place from a look, and leaves a part of the same name from elsewhere alone", () => {
  const screen = (from: string) => `import { Button } from "${from}";\n<Button className={cn("ms-auto sm:w-full -mt-1", wide && "flex-1 bg-danger")} />\n<ButtonRow className="p-2" />`; // test-pattern-allowed: the sample a class-name rule is tried on
  expect(restyled("Screen.tsx", screen("@/components/atoms/Button"))).toEqual(["Screen.tsx:2: Button takes no bg-danger"]);
  expect(restyled("Screen.tsx", screen("./parts"))).toEqual([]);
});
