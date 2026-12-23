import readline from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const say = (answer) => process.stdout.write(`${JSON.stringify(answer)}\n`);
const PICTURE = { picture: Buffer.from("a picture").toString("base64"), pictureType: "image/png" };
const BUTTON = { app: "Edge", program: "edge.exe", box: { x: 100, y: 100, width: 80, height: 30 }, kind: "button", label: "Order", url: "https://ann:secret@example.com/menu", link: "javascript:alert(1)", ...PICTURE };

const REGIONS = [
  { name: "empty", until: 100 }, { name: "button", until: 200 }, { name: "private field", until: 300 }, { name: "painted window", until: 400 }, { name: "silent", until: Infinity },
];

const [startsAfterMs = "0"] = process.argv.slice(2);
await delay(Number(startsAfterMs));
say({ ready: true });

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const [id, verb, numbers] = line.split(" ");
  if (id === "overlays") return;
  const [x, y, width, height] = numbers.split(",").map(Number), answer = { id: Number(id) };
  if (verb === "area") return say({ ...answer, found: "area", app: "Edge", box: { x, y, width, height }, ...PICTURE });
  const { name } = REGIONS.find(({ until }) => x < until);
  if (name === "empty") say({ ...answer, found: "nothing" });
  if (name === "button") say({ ...answer, found: "thing", icon: "aWNvbg==", ...BUTTON });
  if (name === "private field") say({ ...answer, found: verb === "look" ? "thing" : "refused", app: "Edge", box: { x: 200, y: 100, width: 80, height: 30 }, kind: "edit", label: "Password" });
  if (name === "painted window") say({ ...answer, found: "window" });
});
