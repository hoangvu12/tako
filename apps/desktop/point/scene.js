const { send, on } = window.scene;
const byId = (id) => document.getElementById(id);
const picks = byId("picks"), hover = byId("hover"), drag = byId("drag"), nameTag = byId("name");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const DRAG_AFTER = 8, SMALLEST_BOX = 12, STROKE = 1.5, TAG_ROOM = 45, FROM_EDGE = 6;
const NAME_MS = 260, NAME_STAYS_MS = 2_500;
const SOFT = "cubic-bezier(.22, 1, .36, 1)", HURRY = "cubic-bezier(.4, 0, 1, 1)";

let state = null, pointer = null, press = null, nameMotion = null, nameLeaves = 0, saidBefore = false;

function arrow(color, isAdding) {
  const size = isAdding ? 34 : 30, shape = "M5 5 24.320 10.180 13.160 13.160 10.180 24.320Z";
  const badge = `<circle cx="23" cy="23" r="6.8" fill="#fff"/><circle cx="23" cy="23" r="6" fill="${color}"/><path d="M23 20v6M20 23h6" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g stroke-linejoin="round" style="filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.35))">`
    + `<path d="${shape}" fill="#fff" stroke="#fff" stroke-width="4.2"/><path d="${shape}" fill="${color}" stroke="${color}" stroke-width="1.6"/></g>${isAdding ? badge : ""}</svg>`;
  return `image-set(url("data:image/svg+xml,${encodeURIComponent(svg)}") 1x) 5 5, default`;
}

function place(box, { x, y, width, height }) {
  Object.assign(box.style, { left: `${x - STROKE}px`, top: `${y - STROKE}px`, width: `${width + 2 * STROKE}px`, height: `${height + 2 * STROKE}px` });
}

function tagFor({ icon, app, label }) {
  const tag = document.createElement("div");
  tag.className = "tag";
  if (icon) tag.append(Object.assign(new Image(), { src: `data:image/png;base64,${icon}`, alt: "" }));
  tag.append(Object.assign(document.createElement("b"), { textContent: app }), Object.assign(document.createElement("span"), { textContent: label }));
  return tag;
}

function show(box, thing) {
  place(box, thing.box);
  const tag = tagFor(thing);
  box.replaceChildren(tag);
  tag.toggleAttribute("data-inside", thing.box.y - STROKE < TAG_ROOM);
  const over = tag.getBoundingClientRect().right - (innerWidth - FROM_EDGE);
  if (over > 0) tag.style.marginLeft = `${-over}px`;
}

function showHover() {
  const at = pointer && !press?.box ? state.hover : null;
  hover.hidden = !at || at.isPicked;
  if (!hover.hidden) show(hover, at);
  for (const box of picks.children) box.firstElementChild.hidden = ![state.newest, at?.isPicked && at.id].map(String).includes(box.dataset.id);
}

function showPicks() {
  const shown = new Map([...picks.children].map((box) => [box.dataset.id, box]));
  for (const pick of state.picks) {
    let box = shown.get(String(pick.id));
    if (!box) {
      box = Object.assign(document.createElement("div"), { className: "box picked" });
      box.dataset.id = pick.id;
      picks.append(box);
    }
    shown.delete(box.dataset.id);
    show(box, pick);
  }
  for (const box of shown.values()) box.remove();
}

function placeName() {
  if (!pointer || nameTag.hidden) return;
  const width = nameTag.offsetWidth, below = state.isAdding ? 30 : 19;
  const x = pointer.x + 15 + width > innerWidth - FROM_EDGE ? pointer.x - 4 - width : pointer.x + 15;
  const y = pointer.y + below + 22 > innerHeight - FROM_EDGE ? pointer.y - 4 - 22 : pointer.y + below;
  nameTag.style.translate = `${x}px ${y}px`;
}

function say(words) {
  clearTimeout(nameLeaves);
  nameMotion?.cancel();
  nameTag.textContent = words;
  nameTag.hidden = !pointer || !words;
  placeName();
  if (saidBefore) nameMotion = nameTag.animate(calm.matches ? [{ opacity: 0 }, {}] : [{ opacity: 0, scale: .9, filter: "blur(3px)" }, {}], { duration: NAME_MS, easing: SOFT });
  saidBefore = true;
  nameLeaves = setTimeout(hush, NAME_MS + NAME_STAYS_MS);
}

function clearName() {
  clearTimeout(nameLeaves);
  nameMotion?.cancel();
  nameTag.textContent = "";
  nameTag.hidden = true;
}

function hush() {
  clearTimeout(nameLeaves);
  if (!nameTag.textContent) return;
  nameMotion?.cancel();
  nameMotion = nameTag.animate(calm.matches ? [{}, { opacity: 0 }] : [{}, { opacity: 0, scale: .97, filter: "blur(3px)" }], { duration: NAME_MS, easing: HURRY });
  nameMotion.onfinish = clearName;
}

function boxOf(from, to) {
  const x = Math.max(0, Math.min(from.x, to.x)), y = Math.max(0, Math.min(from.y, to.y));
  return { x, y, width: Math.min(innerWidth, Math.max(from.x, to.x)) - x, height: Math.min(innerHeight, Math.max(from.y, to.y)) - y };
}

function endPress() {
  press = null;
  drag.hidden = true;
}

on("state", (next) => {
  const isNew = state?.opening !== next.opening;
  state = next;
  if (isNew) {
    picks.replaceChildren();
    pointer = null;
    saidBefore = false;
    endPress();
    clearName();
  }
  if (state.isNameOver) clearName();
  document.documentElement.style.setProperty("--bright", state.color);
  document.documentElement.toggleAttribute("data-dark", state.isDark);
  document.body.style.cursor = arrow(state.color, state.isAdding);
  document.body.toggleAttribute("data-away", state.isAway);
  showPicks();
  showHover();
  placeName();
});
on("pointer", (at) => {
  pointer = at.x >= 0 && at.y >= 0 && at.x < innerWidth && at.y < innerHeight ? at : null;
  if (pointer) send("move", pointer);
});
on("say", say);
on("hush", hush);

addEventListener("mousemove", (event) => {
  if (!state || (event.clientX === pointer?.x && event.clientY === pointer.y)) return;
  const cameIn = !pointer;
  pointer = { x: event.clientX, y: event.clientY };
  if (cameIn) nameTag.hidden = !nameTag.textContent;
  if (press && (press.box || Math.hypot(pointer.x - press.from.x, pointer.y - press.from.y) >= DRAG_AFTER)) {
    if (!press.box) hush();
    press.box = boxOf(press.from, pointer);
    drag.hidden = false;
    place(drag, press.box);
    hover.hidden = true;
  } else if (cameIn) showHover();
  placeName();
  send("move", pointer);
});
document.documentElement.addEventListener("mouseleave", () => {
  if (press) return;
  pointer = null;
  nameTag.hidden = true;
  if (state) showHover();
  send("leave");
});
addEventListener("mousedown", (event) => {
  event.preventDefault();
  if (state && event.button === 0) press = { from: { x: event.clientX, y: event.clientY }, box: null };
});
addEventListener("mouseup", (event) => {
  if (!press || event.button !== 0) return;
  const { from, box } = press, adds = event.ctrlKey || event.shiftKey;
  endPress();
  if (box && box.width > SMALLEST_BOX && box.height > SMALLEST_BOX) send("area", { ...box, adds });
  else if (!box) send("click", { ...from, adds });
});
addEventListener("contextmenu", (event) => event.preventDefault());
send("ready");
