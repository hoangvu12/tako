/** On Windows titleBarStyle "hidden" without titleBarOverlay removes the caption buttons too, so the renderer draws them:
 * the WCO overlay API cannot style hover. */
/** The canvas colour a window paints before the renderer loads: the light or dark theme's, so neither flashes the other. */
export function windowBackground(prefersDark) {
  return prefersDark ? "#121212" : "#fcfcfc";
}

/** The window `deltaWidth` px wider, inside its screen's work area and never under `minWidth`: it grows to the right,
 * and slides left where the screen ends. `applied` is how much it really grew. */
export function widenedBounds({ contentBounds, workArea, deltaWidth, minWidth }) {
  const width = Math.min(Math.max(contentBounds.width + deltaWidth, minWidth), workArea.width);
  const x = Math.min(Math.max(contentBounds.x, workArea.x), workArea.x + workArea.width - width);
  return { contentBounds: { ...contentBounds, x, width }, applied: width - contentBounds.width };
}

export function windowChromeOptions(platform) {
  if (platform === "darwin") return { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 15 } };
  if (platform === "win32") return { titleBarStyle: "hidden" };
  return {};
}
