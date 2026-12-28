// @vitest-environment happy-dom
import { expect, it } from "vite-plus/test";
import { currentKind, placeTitle, withThisComputer } from "./WorkspacesSettings";

it("names the window's own place by what it is when there is no list: a server connected by hand is never this computer", () => {
  expect(currentKind({ local: false })).toBe("server");
  expect(currentKind({ local: true })).toBe("computer");
  expect(currentKind(null)).toBe("computer");
});

it("always lists This computer on the desktop app, so a window showing a server can switch back", () => {
  const server = { id: "current", name: "780546b093412098ca", color: null, active: true as const, kind: "server" as const };
  const listed = withThisComputer([server], true);
  expect(listed.map((place) => [place.id, place.kind, place.active === true])).toEqual([["local", "computer", false], ["current", "server", true]]);
  expect(listed[0]!.name).toBe("This computer");
  const here = [{ ...server, name: "This computer", kind: "computer" as const }];
  expect(withThisComputer(here, true), "this computer's own page already has it, once").toBe(here);
  expect(withThisComputer([server], false), "a browser").toEqual([server]);
});

it("names a server by its kind when all it has is a machine id, and keeps every real name", () => {
  expect(placeTitle("780546b093412098ca", "Your server")).toBe("Your server");
  expect(placeTitle("nas-at-home", "Your server")).toBe("nas-at-home");
  expect(placeTitle("DESKTOP-CD9J3KM", "Your server")).toBe("DESKTOP-CD9J3KM");
  expect(placeTitle("cafe", "Your server")).toBe("cafe");
});
