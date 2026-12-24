import { placeLook } from "./place-look.mjs";

export function addWorkspaceCommands(commands, { saved, place, open, remove, connect, recolor }) {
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
  commands.add("workspaces/recolor", ({ id, swatch }) => recolor(known(id).id, swatch));
}
