import { expect, it } from "vite-plus/test";

import { deviceNamed } from "./link.ts";

const device = (id: string, name: string, online = true) => ({ id, name, online, alwaysOn: false, self: false });

it("finds a computer by its name or its id, and asks which one when two have that name", () => {
  const laptop = device("laptop", "Travel laptop"), kitchen = device("first", "Kitchen PC"), other = device("second", "kitchen pc", false);
  const devices = [laptop, kitchen, other];
  expect([deviceNamed(devices, " travel LAPTOP "), deviceNamed(devices, "second"), deviceNamed(devices, "Attic")]).toEqual([laptop, other, undefined]);
  expect(() => deviceNamed(devices, "Kitchen PC")).toThrow('The person has 2 computers named "Kitchen PC". Ask them which one they mean, then give its id instead of the name: first (online), second (offline).');
});
