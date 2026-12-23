const { send, on } = window.screens;
const bar = document.getElementById("bar");

on("show", (text) => {
  document.getElementById("who").textContent = text;
  send("size", Math.ceil(bar.getBoundingClientRect().width));
});
document.getElementById("stop").addEventListener("click", () => send("stop"));
send("listening");
