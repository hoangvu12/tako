// The colour of the place a page shows: drawn faintly at the top of its sidebar and on its circle in the rail, and changed
// from its own Settings. This app keeps it. A page learns and changes only the colour of the place it is; the window's own
// rail changes the colour of any place it lists (a right-click on its circle).
import environments from "./environments.cjs";

/** The swatches offered, and the saved colour (environments.cjs ENTRY_COLORS) each is; slate is the plain one. */
const SWATCH_COLORS = Object.freeze({ blue: "blue", green: "teal", amber: "yellow", rose: "red", violet: "purple", slate: null });

/** The swatch a saved colour is offered as; null for none, or a colour no swatch has. */
export function swatchOf(color) {
  if (!environments.ENTRY_COLORS.includes(color)) return null;
  return Object.keys(SWATCH_COLORS).find(swatch => SWATCH_COLORS[swatch] === color) ?? null;
}

/** A place's name and colour; null for no place. */
export function placeLook(entry) {
  if (!entry) return null;
  const color = environments.ENTRY_COLORS.includes(entry.color) ? entry.color : null;
  return { name: entry.name, color, swatch: swatchOf(color) };
}

/**
 * The page's own place's colour (`workspaces:look`) and its change (`workspaces:color`, a swatch or null for none), each
 * behind main's window guard. `place()`: the place on screen (This computer included), which the guard made sure the
 * asking page is; `save(id, color)`: this app's own record of that place. `rail`: the window's own rail, which changes the
 * colour of any place it lists (`workspaces:recolor`, its circle's id and a swatch): `owns(event)` its page asks,
 * `places()` railPlaces' list now, `saved(id)` that place (This computer's too).
 */
export function installPlaceLook({ ipcMain, guard, place, save, rail }) {
  const recolor = (current, swatch) => {
    if (swatch !== null && !Object.keys(SWATCH_COLORS).includes(swatch)) throw new Error("Choose one of the colors.");
    const entry = current();
    if (!entry) throw new Error("This place has no color to change.");
    save(entry.id, swatch === null ? null : SWATCH_COLORS[swatch]);
    return { outcome: "saved", look: placeLook(current()) };
  };
  const color = swatch => recolor(place, swatch);
  ipcMain.handle("workspaces:look", guard(() => placeLook(place())));
  ipcMain.handle("workspaces:color", guard((_event, swatch) => color(swatch)));
  ipcMain.handle("workspaces:recolor", (event, id, swatch) => {
    if (!rail.owns(event)) throw new Error("workspaces:recolor is only available to the window's rail");
    if (!rail.places().some(listed => listed.id === id)) throw new Error("That place isn't here any more.");
    return recolor(() => rail.saved(id), swatch);
  });
  return { color };
}
