import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type Card = "works" | "none" | "does-not-start" | "ends-the-program" | "ends-while-speaking" | "holds-the-rest";

export const pipedPiecesFor = (text: string): Buffer[] =>
  Array.from({ length: 3 }, (_, piece) => Buffer.from(Int16Array.from({ length: 1_920 }, (_sample, at) => text.charCodeAt((piece + at) % text.length) * (at % 97)).buffer));

function pipedProgram([tells, card, on]: readonly string[]): void {
  const usesCard = on === "gpu", tell = (told: object) => appendFileSync(tells!, `${JSON.stringify(told)}\n`);
  const answer = (kind: string, id: number, payload: Uint8Array | string = "") => {
    const body = Buffer.from(payload as string), head = Buffer.alloc(9);
    head.write(kind);
    head.writeUInt32LE(id, 1);
    head.writeUInt32LE(body.length, 5);
    process.stdout.write(Buffer.concat([head, body]));
  };
  tell({ type: "started", on, pid: process.pid });
  if (usesCard && card === "ends-the-program") process.exit(1);
  const readyWith = !usesCard || card === "none" ? ["cpu", "cpu", ""] : card === "does-not-start" ? ["cpu", "cpu", "no memory left"] : ["wgpu", "Made-up Card", ""];
  answer("R", 0, readyWith.join("\x1f"));

  let kept = "";
  process.stdin.on("end", () => process.exit(0)).on("data", (chunk) => {
    const requests = (kept + String(chunk)).split("\0");
    kept = requests.pop()!;
    for (const [kind, id, ...fields] of requests.map((request) => request.split("\x1f"))) {
      tell({ type: kind, id, fields });
      if (kind !== "speak") continue;
      for (const [at, piece] of pipedPiecesFor(fields.at(-1)!).entries()) {
        if (at === 1 && usesCard && card === "ends-while-speaking") return void setTimeout(() => process.exit(1), 100);
        if (at === 1 && card === "holds-the-rest") return;
        answer("S", Number(id), piece);
      }
      answer("D", Number(id));
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) pipedProgram(process.argv.slice(2));
