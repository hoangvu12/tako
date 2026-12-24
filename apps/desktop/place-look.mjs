import environments from "./environments.cjs";

const SWATCH_COLORS = Object.freeze({ blue: "blue", green: "teal", amber: "yellow", rose: "red", violet: "purple", slate: null });

export function swatchOf(color) {
  if (!environments.ENTRY_COLORS.includes(color)) return null;
  return Object.keys(SWATCH_COLORS).find(swatch => SWATCH_COLORS[swatch] === color) ?? null;
}

export function placeLook(entry) {
  if (!entry) return null;
  const color = environments.ENTRY_COLORS.includes(entry.color) ? entry.color : null;
  return { name: entry.name, color, swatch: swatchOf(color) };
}

export function installPlaceLook({ ipcMain, guard, place, save, rail }) {
  const recolor = (current, swatch) => {
    if (swatch !== null && !Object.keys(SWATCH_COLORS).includes(swatch)) throw new Error("Choose one of the colors.");
    const entry = current();
    if (!entry) throw new Error("This place has no color to change.");
    save(entry.id, swatch === null ? null : SWATCH_COLORS[swatch]);
    return { outcome: "saved", look: placeLook(current()) };
  };
  const color = swatch => recolor(place, swatch);
  const recolorSaved = (id, swatch) => recolor(() => rail.saved(id), swatch);
  ipcMain.handle("workspaces:look", guard(() => placeLook(place())));
  ipcMain.handle("workspaces:color", guard((_event, swatch) => color(swatch)));
  ipcMain.handle("workspaces:recolor", (event, id, swatch) => {
    if (!rail.owns(event)) throw new Error("workspaces:recolor is only available to the window's rail");
    if (!rail.places().some(listed => listed.id === id)) throw new Error("That place isn't here any more.");
    return recolorSaved(id, swatch);
  });
  return { color, recolorSaved };
}
