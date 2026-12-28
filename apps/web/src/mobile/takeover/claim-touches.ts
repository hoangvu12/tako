const CLAIMED = {
  "touch-action": "none",
  "user-select": "none",
  "-webkit-user-select": "none",
  "-webkit-touch-callout": "none",
  "-webkit-tap-highlight-color": "transparent",
  "overscroll-behavior": "none",
};

export function claimTouches(surface: HTMLElement): () => void {
  const before = Object.keys(CLAIMED).map((name) => [name, surface.style.getPropertyValue(name)] as const);
  for (const [name, value] of Object.entries(CLAIMED)) surface.style.setProperty(name, value);
  return () => { for (const [name, value] of before) surface.style.setProperty(name, value); };
}
