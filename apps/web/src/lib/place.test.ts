import { describe, expect, it } from "vite-plus/test";
import { effectivePlace, isComputerPlace, placeLabelKey, toolPlace } from "./place";
import { toolSurfaceKind } from "../../../../packages/shared/tool-surface";

describe("where a conversation works", () => {
  it("follows the conversation's pin, and picks by itself without one", () => {
    expect(effectivePlace({ surface: "browser" })).toBe("browser");
    expect(effectivePlace({ surface: "cloud" })).toBe("cloud");
    expect(effectivePlace(null)).toBe("auto");
    expect(effectivePlace(undefined)).toBe("auto");
  });

  it("names places with one label key each", () => {
    expect(placeLabelKey("cloud")).toBe("place.cloud");
    expect(placeLabelKey("auto")).toBe("place.auto");
    expect(isComputerPlace("cloud")).toBe(true);
    expect(isComputerPlace("browser")).toBe(false);
    expect(isComputerPlace("auto")).toBe(false);
  });

  it("gives browser tools the browser, computer tools the conversation's computer, and other tools nothing", () => {
    expect(toolPlace("agent_browser_snapshot", "cloud")).toBe("browser");
    expect(toolPlace("mcp__browser__browser_click", "cloud")).toBe("browser");
    expect(toolPlace("mcp__computer__screenshot", "cloud")).toBe("cloud");
    expect(toolPlace("click", "local")).toBe("local");
    expect(toolPlace("computer_exec", "cloud")).toBe("cloud");
    expect(toolPlace("browser_click", "cloud")).toBe("cloud");
    expect(toolPlace("screenshot", "auto")).toBeNull();
    expect(toolPlace("screenshot", "browser")).toBeNull();
    for (const name of ["Bash", "Read", "list_bots", "recall", "propose_routine", "mcp__agents__ask_bot"]) {
      expect(toolPlace(name, "cloud"), name).toBeNull();
    }
  });

  it("classifies tool names without guessing computer for unrelated tools", () => {
    expect(toolSurfaceKind("agent_browser_open")).toBe("browser");
    expect(toolSurfaceKind("browser__snapshot")).toBe("browser");
    expect(toolSurfaceKind("computer__click")).toBe("computer");
    expect(toolSurfaceKind("desktop_observe")).toBe("computer");
    expect(toolSurfaceKind("Bash")).toBeNull();
    expect(toolSurfaceKind("mcp__agents__list_bots")).toBeNull();
  });
});
