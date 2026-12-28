import { wasCancelled } from "../browser-dialogs.ts";
import { BROWSER_CONTROL_TOOL, controlAnswer, type ControlAnswer, type ControlStep } from "../browser/control-step.ts";
import { textOf, type ToolResult } from "../computers/code-mode/script-tool.ts";
import { partOf, StepFailed, type Screen } from "./screen.ts";

const wasCutOff = (error: unknown): boolean => error instanceof StepFailed && error.message.includes("net::ERR_ABORTED") && !/download/iu.test(error.message);

export type CallBrowser = (name: string, args: Record<string, unknown>) => Promise<ToolResult>;

export function websiteScreen(call: CallBrowser): Screen {
  let notes: string[] = [];
  async function ask<What extends keyof ControlAnswer>(what: What, step: ControlStep): Promise<NonNullable<ControlAnswer[What]>> {
    const result = await call(BROWSER_CONTROL_TOOL, step), { answer, notes: said } = controlAnswer(result), wanted = answer?.[what];
    if (result.isError || !wanted) throw new StepFailed(textOf(result) || "the browser gave no answer", { endsList: result.endsScript === true });
    notes.push(...said);
    if (what === "acted" && said.some(wasCancelled)) throw new StepFailed("the page asked something and got Cancel");
    return wanted;
  }
  return {
    source: "the page in your browser",
    scene: () => ask("scene", { do: "scene" }),
    find: (wanted, waitMs, knownQuestion) => ask("found", { do: "find", wanted, waitMs, knownQuestion }),
    shows: (text, waitMs) => ask("shows", { do: "wait", text, waitMs }),
    read: async (near) => (await ask("read", { do: "read", near })).text,
    async open(url) {
      if (!url) throw new StepFailed("url is missing");
      const opened = () => ask("acted", { do: "open", url });
      return { ...await opened().catch((error: unknown) => { if (wasCutOff(error)) return opened(); throw error; }), isFresh: true };
    },
    press: (at, { answer }) => ask("acted", { do: "press", at, ...answer }),
    type: (at, text) => ask("acted", { do: "type", at, text }),
    choose: (at, text, { answer }) => ask("acted", { do: "choose", at, text, ...answer }),
    key: (key, { answer }) => ask("acted", { do: "key", key, ...answer }),
    scroll: (direction) => ask("acted", { do: "scroll", direction }),
    async picture() {
      const result = await call("agent_browser_screenshot", {}), image = result.content.find((part) => part.type === "image");
      if (image) return { data: image.data, mimeType: image.mimeType };
      notes.push(textOf(result));
      return null;
    },
    async drawnAt(at) {
      const nameless = "number" in at ? await ask("nameless", { do: "nameless" }) : [], own = nameless.find(({ thing }) => "number" in at && thing.number === at.number);
      return own ? { drawn: own.drawn, isOnly: nameless.filter(({ drawn }) => drawn === own.drawn).length === 1, spot: { ...partOf(own.thing, own.view), ...own.sides } } : null;
    },
    alike: async (drawn) => (await ask("nameless", { do: "nameless" })).filter((one) => one.drawn === drawn).map(({ thing }) => thing),
    takeNotes() { const taken = [...new Set(notes)]; notes = []; return taken; },
  };
}
