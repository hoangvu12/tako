import { openBotMouse, partsOf } from "./bot-mouse.mjs";
import { NEEDLE_AT_REST } from "./bot-mouse-motion.mjs";

const { send, on } = window.screens;
const name = document.getElementById("name");
const FROM_TIP = { x: 12.5, y: 16 };
const SMEARS = 0.45, THINS = 0.5, SQUASHES = 0.35, DIPS = 0.1;
const WHITE = "#ffffff", INK = "#16181d";
let beside = FROM_TIP;

const luminance = (color) => partsOf(color).reduce((sum, part, one) => {
  const share = part / 255;
  return sum + [0.2126, 0.7152, 0.0722][one] * (share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4);
}, 0);
function contrast(one, other) {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}
const textOn = (color) => (contrast(WHITE, color) >= contrast(INK, color) ? WHITE : INK);

const placed = (at, from, length, room) => Math.min(Math.max(at + from + length > room ? at - from - length : at + from, 0), room - length) - at;
function placeName({ x, y }) {
  beside = { x: placed(x, FROM_TIP.x, name.offsetWidth, innerWidth), y: placed(y, FROM_TIP.y, name.offsetHeight, innerHeight) };
}
function drawName(frame) {
  const isNamed = Boolean(frame && name.textContent);
  name.style.visibility = isNamed ? "visible" : "hidden";
  if (!isNamed) return;
  const { tip, size, press, needle, opacity } = frame;
  const { x: hx, y: hy } = needle?.heading ?? { x: 0, y: 0 };
  const width = name.offsetWidth, height = name.offsetHeight;
  const along = Math.abs(hx) * width + Math.abs(hy) * height;
  const grow = 1 - SQUASHES * (1 - size) - DIPS * press;
  const stretch = needle ? 1 + SMEARS * needle.share * Math.max(needle.length - NEEDLE_AT_REST, 0) / along : 1;
  const thin = needle ? 1 - THINS * needle.share * (1 - needle.width / NEEDLE_AT_REST) : 1;
  const back = (stretch - 1) * along / 2;
  const middle = { x: beside.x + width / 2, y: beside.y + height / 2 };
  const x = tip.x + (middle.x - hx * back) * grow - width / 2, y = tip.y + (middle.y - hy * back) * grow - height / 2;
  const [a, b, d] = [[hx, hx], [hx, hy], [hy, hy]].map(([one, other]) => grow * (stretch - thin) * one * other);
  name.style.transform = `matrix(${a + grow * thin}, ${b}, ${b}, ${d + grow * thin}, ${x}, ${y})`;
  name.style.opacity = opacity;
}

const mouse = openBotMouse(document.body, drawName);
on("point", ({ to, from, phase, color, name: said }) => {
  name.textContent = said;
  name.style.setProperty("--color", color);
  name.style.setProperty("--text", textOn(color));
  placeName(to);
  mouse.point(to, { from, phase, color, size: 1, isCalm: matchMedia("(prefers-reduced-motion: reduce)").matches });
});
on("carry", (to) => {
  placeName(to);
  mouse.carry(to);
});
on("leave", mouse.leave);
send("listening");
