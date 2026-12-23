// Stands in for point-helper.exe: a screen with a button, a private field, a slow corner and a painted window.
import readline from "node:readline";

const say = (answer) => process.stdout.write(`${JSON.stringify(answer)}\n`);
const PICTURE = Buffer.from("a picture").toString("base64");
const BUTTON = { app: "Edge", program: "edge.exe", box: { x: 100, y: 100, width: 80, height: 30 }, kind: "button", label: "Order", url: "https://ann:secret@example.com/menu", link: "javascript:alert(1)", picture: PICTURE };

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const [id, verb, numbers] = line.split(" ");
  if (id === "overlays") return;
  const [x, y, width, height] = numbers.split(",").map(Number), answer = { id: Number(id) };
  if (verb === "area") return say({ ...answer, found: "area", app: "Edge", box: { x, y, width, height }, picture: PICTURE });
  if (x < 100) return say({ ...answer, found: "nothing" });
  if (x < 200) return say({ ...answer, found: "thing", icon: "aWNvbg==", ...BUTTON });
  if (x < 300) return say({ ...answer, found: verb === "look" ? "thing" : "refused", app: "Edge", box: { x: 200, y: 100, width: 80, height: 30 }, kind: "edit", label: "Password" });
  if (x < 400) return say({ ...answer, found: "window" });
});
