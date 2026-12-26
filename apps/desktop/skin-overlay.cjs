"use strict";

const SKIN_CHROME = Object.freeze({
  midnight: Object.freeze({ color: "#121212" }),
  atelier: Object.freeze({ color: "#f5f1eb" }),
  foundry: Object.freeze({ color: "#100e0b" }),
  lagoon: Object.freeze({ color: "#dfeceb" }),
  graphite: Object.freeze({ color: "#111214" }),
  linen: Object.freeze({ color: "#eceff3" }),
  tako: Object.freeze({ color: "#121014" }),
  daylight: Object.freeze({ color: "#fdfdfd" }),
  meadow: Object.freeze({ color: "#ffffff" }),
  pop: Object.freeze({ color: "#fdf5ea" }),
  grok: Object.freeze({ color: "#fdfdfd" }),
  "grok-dark": Object.freeze({ color: "#121212" }),
  halloween: Object.freeze({ color: "#110d16" }),
});

function skinChrome(skin) {
  return SKIN_CHROME[skin];
}

function isKnownSkin(skin) {
  return Object.hasOwn(SKIN_CHROME, skin);
}

function skinIsLight(skin) {
  const hex = skinChrome(skin).color;
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 127.5;
}

module.exports = { SKIN_CHROME, skinChrome, isKnownSkin, skinIsLight };
