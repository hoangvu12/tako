const { send, on } = window.screens;
const bar = document.getElementById("bar");

on("show", ({ text, colors }) => {
  document.getElementById("who").textContent = text;
  document.getElementById("faces").replaceChildren(...colors.map((color) => {
    const face = document.createElement("i");
    face.style.background = color;
    return face;
  }));
  send("size", Math.ceil(bar.getBoundingClientRect().width));
});
document.getElementById("stop").addEventListener("click", () => send("stop"));
send("listening");
