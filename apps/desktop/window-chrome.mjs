export function windowBackground(prefersDark) {
  return prefersDark ? "#121212" : "#fcfcfc";
}

export function widenedBounds({ contentBounds, workArea, deltaWidth, minWidth }) {
  const width = Math.min(Math.max(contentBounds.width + deltaWidth, minWidth), workArea.width);
  const x = Math.min(Math.max(contentBounds.x, workArea.x), workArea.x + workArea.width - width);
  return { contentBounds: { ...contentBounds, x, width }, applied: width - contentBounds.width };
}

/** On Windows titleBarStyle "hidden" without titleBarOverlay removes the caption buttons too, so the renderer draws them:
 * the WCO overlay API cannot style hover. */
export function windowChromeOptions(platform) {
  if (platform === "darwin") return { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 15 } };
  if (platform === "win32") return { titleBarStyle: "hidden" };
  return {};
}
