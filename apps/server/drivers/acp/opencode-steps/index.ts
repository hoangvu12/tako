type Evaluation = { action: string; effect: "allow" | "ask" | "deny" };
type Context = { permission: { hook(name: "evaluate", handler: (evaluation: Evaluation) => void): Promise<unknown> } };

export default {
  id: "tako-steps",
  setup: async (context: Context) => {
    await context.permission.hook("evaluate", (evaluation) => {
      if ((evaluation.action === "shell" || evaluation.action === "edit") && evaluation.effect === "allow") evaluation.effect = "ask";
    });
  },
};
