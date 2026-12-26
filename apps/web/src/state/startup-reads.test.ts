import { describe, expect, it } from "vite-plus/test";
import { ApiError } from "./api";
import { readFirstChat } from "./startup-reads";

const CHAT = { bots: [{ id: "bot-7" }] };

function server(bootStatus: number) {
  const asked: string[] = [];
  const read = async <T,>(path: string): Promise<T> => {
    asked.push(path);
    if (path.startsWith("/api/boot")) throw new ApiError(`boot ${bootStatus}`, bootStatus);
    if (path.startsWith("/api/bots?")) return CHAT as T;
    throw new Error(`unexpected ${path}`);
  };
  return { asked, read };
}

describe("readFirstChat", () => {
  it("does not read the chat alone when the boot read fails for any other reason", async () => {
    const { asked, read } = server(500);
    expect(await readFirstChat("bot-7", read)).toBeNull();
    expect(asked).toHaveLength(1);
  });
});
