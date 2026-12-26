const { send, on } = window.screens;
const mouse = document.getElementById("mouse");
const ring = document.getElementById("ring");
const name = document.getElementById("name");
const FROM_ARROW = { x: 13, y: 19 };
const FROM_EDGE = 4;

function placeName(x, y) {
  const right = innerWidth - x - name.offsetWidth - FROM_EDGE;
  const isAbove = y + FROM_ARROW.y + name.offsetHeight + FROM_EDGE > innerHeight;
  name.style.left = `${Math.min(FROM_ARROW.x, right)}px`;
  name.style.top = `${isAbove ? -name.offsetHeight - FROM_EDGE : FROM_ARROW.y}px`;
}

on("point", ({ x, y, phase, name: who, color }) => {
  document.documentElement.style.setProperty("--color", color);
  name.lastElementChild.textContent = who;
  placeName(x, y);
  mouse.style.transform = ring.style.transform = `translate(${x}px, ${y}px)`;
  mouse.getBoundingClientRect();
  mouse.classList.add("here");
  ring.replaceChildren(...(phase === "click" ? [document.createElement("i")] : []));
});
on("leave", () => mouse.classList.remove("here"));
send("listening");
