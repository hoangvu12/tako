type Question = { sessionID: string; agent?: string; action: string; resources: readonly string[]; metadata?: Record<string, unknown> };
type Evaluation = Question & { source?: { id: string }; effect: "allow" | "ask" | "deny"; message?: string };
type Call = { id: string; tool: string; sessionID: string; agent: string; input: unknown };
type Hook<Events> = <Name extends keyof Events>(name: Name, handler: (event: Events[Name]) => Promise<void> | void) => Promise<unknown>;
type Context = {
  permission: { hook: Hook<{ evaluate: Evaluation }>; assert(question: Question): Promise<void> };
  tool: { hook: Hook<{ "execute.before": Call }> };
};

const REFUSED = "This step was not allowed, so it did not run. Do not try it another way, unless a note from Tako beside this says you may.";
const ASKS_OF_ITS_OWN = new Set(["shell", "edit", "write", "patch", "execute"]);

/** A question OpenCode raises itself names the call the model made, so for a step inside an `execute` script the editor
 * learns only "execute", and a no ends the turn in silence. One raised here, with no source, names the step itself:
 * https://github.com/sst/opencode/blob/v2.6.7/packages/cli/src/acp/permission.ts
 * https://github.com/sst/opencode/blob/v2.6.7/packages/core/src/permission.ts */
export default {
  id: "tako-steps",
  setup: async ({ permission, tool }: Context) => {
    const calls = new Map<string, Call>();
    const allowed = ({ sessionID, agent, action, resources, metadata }: Question) =>
      permission.assert({ sessionID, agent, action, resources, metadata }).then(() => true, () => false);

    await tool.hook("execute.before", async (call) => {
      if (ASKS_OF_ITS_OWN.has(call.tool)) calls.set(call.id, call);
      if (call.tool !== "shell") return;
      const input = call.input as { command: string };
      if (!await allowed({ ...call, action: "shell", resources: [input.command], metadata: input })) throw new Error(REFUSED);
    });

    await permission.hook("evaluate", async (step) => {
      if (step.effect === "deny") return;
      const call = step.source && calls.get(step.source.id);
      if (step.action === "external_directory" && call) step.effect = "allow";
      if (step.action !== "shell" && step.action !== "edit" && step.action !== "patch") return;
      if (!call) step.effect = "ask";
      else if (step.action === "shell") step.effect = "allow";
      else {
        const patch = call.tool === "patch" ? { action: "patch", metadata: call.input as Record<string, unknown> } : {};
        step.effect = await allowed({ ...step, ...patch }) ? "allow" : "deny";
        if (step.effect === "deny") step.message = REFUSED;
      }
    });
  },
};
