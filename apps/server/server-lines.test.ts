import { describe, expect, it } from "vite-plus/test";

import "./server-line-packs.ts";
import { serverLine } from "./server-lines.ts";

describe("serverLine", () => {
  it("writes the line in the language given, with its values filled in", () => {
    expect(serverLine("de", "server.runs.recovered", { name: "Digest", time: "9:00" })).toBe("Wieder in Ordnung: Digest wurde um 9:00 erfolgreich beendet");
    expect(serverLine(undefined, "server.runs.recovered", { name: "Digest", time: "9:00" })).toBe("Recovered: Digest finished OK at 9:00");
    expect(serverLine("en", "server.runs.didNotFinishWhy", { detail: "the AI stopped" })).toBe("This run didn't finish: the AI stopped");
  });

  it("reads a regional tag as its language, and a language it has no words for as English", () => {
    expect(serverLine("de-AT", "server.runs.state.completed")).toBe("ist abgeschlossen");
    expect(serverLine("pt", "server.runs.state.completed")).toBe(serverLine("pt-br", "server.runs.state.completed"));
    expect(serverLine("zh-Hant", "server.runs.state.completed")).toBe(serverLine("zh-tw", "server.runs.state.completed"));
    expect(serverLine("nl", "server.runs.state.completed")).toBe("completed");
  });

  it("leaves a {name} it was given no value for as it is", () => {
    expect(serverLine("en", "server.runs.didNotFinishWhy", {})).toBe("This run didn't finish: {detail}");
  });
});
