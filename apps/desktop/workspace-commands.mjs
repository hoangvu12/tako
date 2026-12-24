import { placeLook } from "./place-look.mjs";

const NOT_CREATED = {
  dev: "Only the installed app can make an environment.",
  name: "Give the environment a name of up to 60 characters.",
  duplicate: "An environment with this name is already here.",
};

export function addWorkspaceCommands(commands, { saved, place, open, remove, connect, create, recolor }) {
  const known = id => {
    const entry = place(id);
    if (!entry) throw new Error("No workspace has this id; list the workspaces again.");
    return entry;
  };
  const listed = entry => {
    const { name, swatch } = placeLook(entry);
    return { id: entry.id, name, swatch, kind: entry.kind === "local" ? "on this computer" : "server", ...(entry.origin ? { address: entry.origin } : {}), shown: entry.id === saved().activeId };
  };
  commands.add("workspaces/list", () => [place("local"), ...saved().environments].map(listed));
  commands.add("workspaces/open", async ({ id }) => {
    const result = await open(known(id).id);
    if (result === false || result?.ok === false) throw new Error("The app could not open this workspace.");
    return { outcome: "opened" };
  });
  commands.add("workspaces/remove", async ({ id }) => {
    const result = await remove(known(id).id);
    if (result?.error === "active") throw new Error("This environment is open; open another one first.");
    if (result === false || result?.ok === false || place(id)) throw new Error("The app could not remove this workspace.");
    return { outcome: "removed" };
  });
  commands.add("workspaces/add", async ({ pairingLink, name }) => ({ outcome: (await connect(pairingLink, name)) ? "connected" : "not connected: the person said no, or the server didn't answer" }));
  commands.add("workspaces/create", ({ name }) => {
    const result = create(name);
    if (!result.ok) throw new Error(NOT_CREATED[result.error] ?? "The app could not make this environment.");
    return listed(result.state.environments.at(-1));
  });
  commands.add("workspaces/recolor", ({ id, swatch }) => recolor(known(id).id, swatch));
}
