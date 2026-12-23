import { describe, expect, it } from "vite-plus/test";
import { ownerOnlyConversation } from "./cloud-owner-turns.ts";

const OWNER = "p_owner", GUEST = "p_guest";
const ownerPerson = (person: string | undefined) => person === OWNER;
const said = (id: string, person?: string) => ({ id, role: "user", ...(person ? { sender: { id: person } } : {}) });
const reply = (id: string) => ({ id, role: "bot" });
const cardAnswerer = () => undefined;

describe("whose conversation it is", () => {
  it("an owner-only conversation is the same test for what may feed other turns (memory, recall, the brief)", () => {
    expect(ownerOnlyConversation([said("o1", OWNER), reply("r1")], ownerPerson, cardAnswerer)).toBe(true);
    expect(ownerOnlyConversation([said("g1", GUEST), said("o1", OWNER)], ownerPerson, cardAnswerer)).toBe(false);
    expect(ownerOnlyConversation([said("x1"), reply("r1")], ownerPerson, cardAnswerer)).toBe(false);
    expect(ownerOnlyConversation([said("x1"), reply("r1")], ownerPerson, cardAnswerer, "x1")).toBe(true);
    expect(ownerOnlyConversation([], ownerPerson, cardAnswerer)).toBe(true);
  });
});
